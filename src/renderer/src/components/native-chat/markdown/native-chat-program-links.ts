import type { Link, LinkReference, Root, RootContent } from 'mdast'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { parseLoupistObjectLink } from '../../../../../shared/loupist/object-link'
import { commentMarkdownParsePlugins } from '../../../../../shared/comment-markdown-parse-plugins'

const parser = unified().use(remarkParse).use(commentMarkdownParsePlugins)

export function linkedProgramIds(markdown: string): string[] {
  const definitions = new Map<string, string>()
  const links: (Link | LinkReference)[] = []
  function visit(node: Root | RootContent) {
    if (node.type === 'blockquote' || node.type === 'delete') {
      return
    }
    if (node.type === 'definition' && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url)
    }
    if (node.type === 'link' || node.type === 'linkReference') {
      links.push(node)
    }
    if ('children' in node) {
      node.children.forEach(visit)
    }
  }
  visit(parser.parse(markdown))
  const ids = new Set<string>()
  for (const node of links) {
    const url = node.type === 'link' ? node.url : definitions.get(node.identifier)
    const link = url ? parseLoupistObjectLink(url) : null
    if (link?.kind === 'programs' && link.id) {
      ids.add(link.id)
    }
  }
  return [...ids]
}
