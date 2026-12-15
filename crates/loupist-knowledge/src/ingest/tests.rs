use super::*;

const HEADER: &str = "symbol,period,metric,unit,currency,basis,scope,lang,scale,value\r\n";
fn batch(s: &str) -> Batch {
    prepare(s, &Trust::custom(Some(40)).unwrap()).unwrap()
}

fn preview_only(raw: &str) -> String {
    let result = batch(raw);
    assert!(result.figures.is_empty() && result.chart.is_none(), "{raw}");
    assert!(!result.blocks.is_empty(), "{raw}");
    result.blocks.join("\n")
}

#[test]
fn explicit_instrument_identity_survives_format_changes_without_merging_namesakes() {
    let csv = "instrument,symbol,period,metric,value,unit,currency,scope,basis\ncrypto,BTC,2025,market_cap,1.010,USDT,USDT,network,reported";
    let figure = batch(csv).figures.remove(0);
    assert_eq!(figure.amount, "1.010 USDT");
    assert_eq!(figure.observation.measurement.metric, "market_cap");
    assert_eq!(
        figure.subject.assets[0].1,
        crate::AssetKind::Instrument {
            category: "crypto".into()
        }
    );
    let raw = r#"{"symbol":"BTC","period":"2025","scope":"network","basis":"reported","unit":"BTC","rows":[{"instrument":"crypto","metric":"supply","value":"1"},{"instrument":"index","metric":"supply","value":"2"},{"instrument":"crypto","terms":"wrapped","metric":"supply","value":"3"}]}"#;
    let rows = batch(raw).figures;
    assert_eq!(rows[0].subject.asset_id, figure.subject.asset_id);
    assert_ne!(rows[1].subject.asset_id, figure.subject.asset_id);
    assert_ne!(rows[2].subject.asset_id, figure.subject.asset_id);
    preview_only(&csv.replace("USDT", "usdt"));
    preview_only(
        &csv.replace("instrument,symbol", "instrument,lei,symbol")
            .replace("crypto,BTC", "crypto,1234,BTC"),
    );
}

#[test]
fn parent_amounts_are_shown_once_and_never_assigned_to_children() {
    let periods = r#"{"symbol":"GOOG","unit":"USD","currency":"USD","scope":"group","basis":"GAAP","Revenue":42,"rows":[{"period":"2023"},{"period":"2024"}]}"#;
    let prices = r#"{"symbol":"GOOG","last":42,"rows":[{"timestamp":0},{"timestamp":60000}]}"#;
    for (raw, field) in [(periods, "Revenue"), (prices, "last")] {
        let block = preview_only(raw);
        assert_eq!(block.matches(&format!("| {field} | 42 |")).count(), 1);
        assert!(block.contains("/rows/1"));
    }
    preview_only(r#"{"symbol":"GOOG","last":42,"rows":[{"timestamp":0,"close":1}]}"#);
}

#[test]
fn chart_detection_only_accepts_complete_bars_in_range() {
    for fields in [
        r#""open":1"#,
        r#""high":2,"low":1"#,
        r#""open":1,"low":2,"high":3"#,
        r#""open":3,"low":1,"high":2"#,
        r#""open":3,"low":3,"high":4"#,
        r#""open":1,"low":1,"high":1"#,
        r#""volume":-1"#,
    ] {
        preview_only(&format!(
            r#"{{"symbol":"TM","timestamp":0,"close":2,{fields}}}"#
        ));
    }
    preview_only("symbol,timestamp,last\nTM,8640000000060000,2");
    let valid = batch("symbol,timestamp,open,low,high,price,volume\nTM,8640000000000000,1,1,2,2,0");
    assert_eq!(valid.chart.unwrap()["bars"][0]["close"], 2.0);
}

#[test]
fn scale_language_and_calendar_month_must_be_unambiguous() {
    let raw = "symbol,period,metric,unit,currency,basis,scope,scale,value\nGOOG,2024-01,Revenue,USD,USD,GAAP,group,trillion,1";
    preview_only(raw);
    let english = raw.replace("scale,value", "scale,value,lang") + ",en";
    assert_eq!(
        batch(&english).figures[0].observation.value.value,
        "1000000000000"
    );
    preview_only(&english.replace("2024-01", "2024-+1"));
}

#[test]
fn exact_across_formats() {
    let mut csv = HEADER.to_string();
    let mut json = String::from(
        r#"{"entity":"삼성전자","date":"2024-02-29","currency":"KRW","unit":"통화","scope":"group","basis":"reported","scale":"억","lang":"ko","a~/b":["#,
    );
    for i in 0..200 {
        csv.push_str(&format!(
            "005930,2024-Q1,매출액,통화,KRW,reported,group,ko,억,\"{i}.010\"\r\n"
        ));
        if i != 0 {
            json.push(',')
        }
        json.push_str(&format!(r#"{{"metric":"매출액","value":{i}.010}}"#));
    }
    json.push_str("]}");
    for raw in [csv, json] {
        let start = std::time::Instant::now();
        let result = batch(&raw);
        eprintln!("200 rows ({}) {:?}", &raw[..1], start.elapsed());
        assert_eq!(result.figures.len(), 200);
        for (i, f) in result.figures.iter().enumerate() {
            assert_eq!(&raw[f.start..f.end], format!("{i}.010"));
            assert_eq!(f.observation.measurement.metric, "revenue");
            if raw.starts_with('{') {
                assert_eq!(f.pointer, format!("/a~0~1b/{i}/value"))
            } else {
                assert_eq!(f.row, i + 2)
            }
        }
        assert_eq!(result.figures[199].observation.value.value, "19901000000");
    }
}
#[test]
fn ambiguous_inputs_never_publish() {
    for s in [
        r#"{"x":[{"a":1,"\u0061":2}]}"#,
        "x,y;y\n1,2",
        "x,x\n1,2",
        "x,y\n1,\"2",
    ] {
        assert!(prepare(s, &Trust::paste()).is_err(), "{s}")
    }
    let data = format!(
        r#"{{"symbol":"GOOG","currency":"USD","results":[{}]}}"#,
        vec![r#"{"nested":{"unclassified":3}}"#; 25].join(",")
    );
    let result = batch(&data);
    assert_eq!(result.blocks.len(), 2);
    for item in ["GOOG", "USD", "/results/24/nested"] {
        assert!(result.blocks[1].contains(item))
    }
    assert!(
        batch("symbol,date,open,high,low,close,volume\nTM,2024-01-02,1,3,1,2,50")
            .chart
            .is_some()
    );
    for v in ["1e6", "1.3%", "3.4.5", "-", "0x10"] {
        assert!(batch(&format!(
            "{HEADER}GOOG,2024,revenue,USD,USD,GAAP,group,en,1,{v}"
        ))
        .figures
        .is_empty())
    }
}
#[test]
fn incompatible_scales_and_definitions() {
    use metrics::{metric, scale};
    for (lang, label, token, power) in [
        ("en", "Revenue", "billion", 9),
        ("de", "Umsatz", "Billion", 12),
        ("es", "Ingresos", "billón", 12),
        ("fr", "Chiffre d’affaires", "milliard", 9),
        ("fr", "Chiffre d'affaires", "milliard", 9),
        ("ko", "매출액", "억", 8),
        ("ja", "売上高", "万", 4),
        ("zh-Hant", "營業收入", "億", 8),
        ("zh-Hans", "营业收入", "仟", 3),
    ] {
        assert_eq!(metric(lang, label).as_deref(), Some("revenue"));
        assert_eq!(scale(lang, token), Some(power));
    }
    assert_eq!(
        metric("ko", "조정 영업이익").unwrap(),
        "adjusted:operating_income"
    );
    assert_eq!(metric("en", "Adjusted EBITDA").unwrap(), "adjusted:ebitda");
    assert_eq!(metric("en", "Non-GAAP EPS").unwrap(), "non-gaap:eps");
}
#[test]
fn never_coalesce_siblings() {
    for (a, b) in [
        ("005930", "005935"),
        ("GOOG", "GOOGL"),
        ("BRK.A", "BRK.B"),
        ("VOW.DE", "VOW3.DE"),
        ("7203.T", "TM"),
        ("2330.TW", "TSM"),
        ("9988.HK", "BABA"),
    ] {
        let find = |symbol: &str| {
            batch(&format!(
                "{HEADER}{symbol},2024,revenue,USD,USD,GAAP,group,en,1,42"
            ))
            .figures
            .remove(0)
            .subject
        };
        let (x, y) = (find(a), find(b));
        assert_eq!(x.assets[0], y.assets[0]);
        assert_ne!(x.asset_id, y.asset_id);
        assert_ne!(x.assets[x.assets.len() - 2], y.assets[y.assets.len() - 2]);
        if b == "TM" {
            assert!(
                matches!(&y.assets[2].1,crate::AssetKind::Security{underlying:Some(link),..} if link.security_id==x.assets[1].0)
            )
        }
    }
    for name in [
        "Samsung",
        "삼성",
        "Mitsubishi",
        "Alibaba",
        "Tata",
        "Siemens",
        "SK",
        "BYD",
        "Reliance",
        "Ping An",
    ] {
        let result=batch(&format!("entity,period,metric,unit,currency,basis,scope,value\n{name},2024,revenue,USD,USD,GAAP,group,1"));
        assert_eq!(result.identity_review, [name]);
        assert!(result.figures.is_empty())
    }
}

#[test]
fn wide_rows_are_atomic_and_retain_the_raw_cell() {
    let raw="entity,period,unit,currency,scope,basis,Revenue,Adjusted EBITDA\nToyota,2024,USD,USD,group,reported,1.00,-3";
    let result = batch(raw);
    assert_eq!(result.figures.len(), 2);
    let f = &result.figures[0];
    assert_eq!(f.label, "Adjusted EBITDA");
    assert_eq!(&raw[f.start..f.end], "-3");
    for bad in [
        raw.replace("Revenue", "unknown"),
        raw.replace("2024", "2024-Q5"),
        raw.replace("1.00", "10e2"),
        raw.replace("group", "unknown"),
    ] {
        assert!(batch(&bad).figures.is_empty())
    }
}
