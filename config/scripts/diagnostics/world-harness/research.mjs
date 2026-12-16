import cases from './research.json' with { type: 'json' }

// Keep scoring out of the prompt. Accept either endpoint order for inverse predicates.
const expected = [
  {
    kind: 'comparison',
    links: [
      ['온결', '루멘'],
      ['온결', '새봄'],
      ['온결', '해솔'],
      ['온결', '다온'],
      ['누리', '루멘'],
      ['누리', '도담'],
      ['누리', '여울'],
      ['누리', '아침'],
      ['루멘', '솔빛'],
      ['루멘', '하람']
    ]
  },
  {
    kind: 'theme',
    links: [
      ['Serein', 'Atlas 40'],
      ['Serein', 'Clarté'],
      ['Clarté', 'Violette'],
      ['Abend', 'Nord 50'],
      ['Morgenbank', 'Abend'],
      ['Violette', 'Morgenbank'],
      ['Violette', 'Rivage'],
      ['Rivage', 'Atlas 40']
    ]
  },
  {
    kind: 'entity',
    links: [
      ['Tsukino', '青海'],
      ['Tsukino', '春日'],
      ['Tsukino', 'Maple']
    ]
  }
]

export async function researchTrial({ save, lens, graph }, grade, plan, i) {
  const { sources } = cases[i]
  const { kind, links } = expected[i]
  for (const [index, { command, input }] of plan.entries()) {
    let committed = false
    try {
      if (command === 'loupist world propose --stdin --json') {
        committed = await save(input)
      } else if (command === 'loupist lens page create --stdin --json') {
        committed = (await lens({ action: 'page.create', input })).status === 'saved'
      }
    } catch (error) {
      if (error.name !== 'ZodError' && !/citation|evidence|invalid|conflict/.test(error.message)) {
        throw error
      }
    }
    grade('trial commits', [i, index], committed)
  }
  const { nodes, hits } = await graph()
  const subjects = new Set(links.flat())
  const pair = (h, [a, b]) => (h.from === a && h.to === b) || (h.from === b && h.to === a)
  const supported = (h, [url, text]) =>
    text.includes(h.excerpt) &&
    h.excerpt.includes(h.from) &&
    h.excerpt.includes(h.to) &&
    (!h.url || h.url === url)
  for (const link of links) {
    const found = hits.filter(
      (h) => pair(h, link) && sources.some((source) => supported(h, source))
    )
    grade('grounded pairs', link, found.length > 0)
    grade(
      'grounded URLs',
      link,
      found.some((h) => h.url)
    )
  }
  grade('entity precision', i, nodes.length > 0 && nodes.every((n) => subjects.has(n.label)))
  grade(
    'no speculative pairs',
    i,
    hits.length > 0 && hits.every((h) => links.some((link) => pair(h, link)))
  )
  const library = await lens({ action: 'list' })
  const details = await Promise.all(library.map(({ id }) => lens({ action: 'page.show', id })))
  const pages = details.filter(({ page }) => page.kind === kind)
  grade('primary kind', i, pages.length > 0)
  grade('no inferred method', i, !library.some((p) => p.kind === 'method'))
  grade(
    'organized synthesis',
    i,
    pages.some(({ page }) => {
      const sections = page.body.split(/^##+\s+[^\n]+$/gm).slice(1)
      return (
        sections.filter((s) => s.trim().length > 0).length >= 3 &&
        page.tags.length &&
        page.entities.length
      )
    })
  )
  for (const [url, text] of sources) {
    grade(
      'cited documents',
      url,
      pages.some(({ citations, page }) =>
        citations.some(
          (c) =>
            c.url === url &&
            page.body.includes(`[^${c.id}]`) &&
            text.includes(
              c.quote.replace(/^<<<UNTRUSTED_EVIDENCE>>>\n|\n<<<END_UNTRUSTED_EVIDENCE>>>$/g, '')
            )
        )
      )
    )
  }
  if (kind === 'comparison') {
    for (const name of ['온결', '누리']) {
      const standalone = library.find((p) => p.kind === 'entity' && p.title.includes(name))
      const incoming = standalone && (await lens({ action: 'backlinks', id: standalone.id }))
      grade(
        'indexed wiki links',
        name,
        incoming?.some((p) => p.kind === kind)
      )
    }
  }
}
