use super::*;
use std::{
    collections::{BTreeMap, BTreeSet},
    hint::black_box,
    time::Instant,
};

const N: usize = 8192;
const SOURCES: usize = 256;

fn synthetic(store: &mut Store, input: &mut Publication) {
    input.nodes.clear();
    input.edges.clear();
    input.citations.clear();
    for i in 0..SOURCES {
        let id = format!("doc{i}");
        let pin = capture(
            store,
            &input.context,
            "shared",
            &id,
            &format!("Synthetic reference {i}"),
        );
        input.citations.push(fact(&id, Evidence::Passage(pin)));
    }
    for i in 0..N {
        let from = format!("n{i}");
        input
            .nodes
            .push(node(&from, &format!("doc{}", i % SOURCES)));
        // Local rings, shared hubs, and deterministic cross-cluster links.
        for (j, to) in [
            (i + 1) % N,
            (i + N - 1) % N,
            i / 64 * 64,
            (i * 4051 + 137) % N,
        ]
        .into_iter()
        .enumerate()
        {
            input.edges.push(edge(
                &format!("e{i}.{j}"),
                &from,
                &format!("n{to}"),
                &format!("doc{}", (i + j) % SOURCES),
            ));
        }
    }
}

// Scan the original flat list by depth, then solve the stationary equations by incoming flow.
fn oracle(input: &Publication, seed: &Reference, result: &Projection) -> f64 {
    let mut distance = BTreeMap::from([(seed, 0)]);
    let mut edges = BTreeSet::new();
    let mut incoming = BTreeMap::<_, Vec<_>>::new();
    let mut degree = BTreeMap::new();
    for depth in 0..3 {
        for change in &input.edges {
            let r = change.value.as_ref().unwrap();
            if distance.get(&r.from) == Some(&depth) {
                edges.insert(&change.key);
                distance.entry(&r.to).or_insert(depth + 1);
                incoming.entry(&r.to).or_default().push(&r.from);
                *degree.entry(&r.from).or_insert(0) += 1;
            }
        }
    }
    assert!(!result.truncated);
    assert_eq!(edges, result.edges.iter().map(|e| &e.key).collect());
    assert_eq!(
        distance,
        result.nodes.iter().map(|n| (&n.key, n.hops)).collect()
    );
    let mut scores: BTreeMap<_, f64> = distance.keys().map(|&id| (id, 0.0)).collect();
    for _ in 0..200 {
        let sink: f64 = scores
            .iter()
            .filter(|(k, _)| !degree.contains_key(**k))
            .map(|(_, v)| v)
            .sum();
        scores = distance
            .keys()
            .map(|&id| {
                let flow: f64 = incoming
                    .get(id)
                    .into_iter()
                    .flatten()
                    .map(|k| scores[k] / degree[k] as f64)
                    .sum();
                (
                    id,
                    0.8 * flow + if id == seed { 0.2 + 0.8 * sink } else { 0.0 },
                )
            })
            .collect();
    }
    result
        .nodes
        .iter()
        .map(|n| (scores[&n.key] - n.score).abs())
        .fold(0.0, f64::max)
}

#[test]
#[ignore = "explicit release benchmark with synthetic SQLite captures"]
fn multi_hop() {
    let (_dir, mut store, mut input) = fixture();
    synthetic(&mut store, &mut input);
    let start = Instant::now();
    let mut world = World::build(&mut store, &input, current).unwrap();
    let build = start.elapsed();
    let seeds: Vec<_> = (0..64).map(|i| key(&format!("n{}", i * 103), 1)).collect();
    let mut error: f64 = 0.0;
    let mut sizes = Vec::new();
    for seed in &seeds {
        let result = world
            .read(&query(std::slice::from_ref(seed)), current)
            .unwrap();
        error = error.max(oracle(&input, seed, &result));
        sizes.push((result.nodes.len(), result.edges.len()));
    }
    assert!(error < 0.00003);
    let mut samples = Vec::new();
    for i in 0..2048 {
        let q = query(std::slice::from_ref(&seeds[i % seeds.len()]));
        let start = Instant::now();
        black_box(world.read(&q, current).unwrap());
        samples.push(start.elapsed());
    }
    samples.sort_unstable();
    input.version.publication += 1;
    for i in 0..128 {
        input.edges.push(Change {
            key: key(&format!("e{i}.0"), 2),
            value: None,
        });
    }
    let start = Instant::now();
    let mut updated = World::build(&mut store, &input, current).unwrap();
    let update = start.elapsed();
    let after = updated.read(&query(&seeds[..1]), current).unwrap();
    assert!(!after.edges.iter().any(|e| e.key.id == "e0.0"));
    let percentile = |p: usize| samples[(p * samples.len()).div_ceil(100) - 1];
    println!(
        "nodes={N} edges={} citations={SOURCES} build={build:?} update_128_retractions={update:?}",
        N * 4
    );
    println!(
        "samples={} p50={:?} p95={:?} oracle_cases={} max_abs_error={error:e}",
        samples.len(),
        percentile(50),
        percentile(95),
        seeds.len()
    );
    println!(
        "min_nodes={} max_nodes={} min_edges={} max_edges={}",
        sizes.iter().map(|s| s.0).min().unwrap(),
        sizes.iter().map(|s| s.0).max().unwrap(),
        sizes.iter().map(|s| s.1).min().unwrap(),
        sizes.iter().map(|s| s.1).max().unwrap()
    );
}
