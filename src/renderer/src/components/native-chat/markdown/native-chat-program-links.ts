import type { Root, RootContent } from 'mdast'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { parseLoupistObjectLink } from '../../../../../shared/loupist/object-link'
import { commentMarkdownParsePlugins } from '../../../../../shared/comment-markdown-parse-plugins'
import { remarkNativeChatFileDestinations } from './native-chat-markdown-file-destinations'

const parser = unified().use(remarkParse).use(commentMarkdownParsePlugins)

export function linkedProgramIds(markdown: string): string[] {
  const ids = new Set<string>()
  function visit(node: Root | RootContent) {
    if (node.type === 'blockquote' || node.type === 'delete') {
      return
    }
    if (node.type === 'link' && node.url.startsWith('#loupist:')) {
      const link = parseLoupistObjectLink(node.url.slice(1))
      if (link?.kind === 'programs' && link.id) {
        ids.add(link.id)
      }
    }
    if ('children' in node) {
      node.children.forEach(visit)
    }
  }
  const root = parser.parse(markdown)
  remarkNativeChatFileDestinations()(root)
  visit(root)
  return [...ids]
}
