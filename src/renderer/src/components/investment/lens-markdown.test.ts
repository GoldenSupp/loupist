import { Editor } from '@tiptap/core'
import { expect, it } from 'vitest'
import { commitRichMarkdownSerialization } from '../editor/rich-markdown/document/rich-markdown-serialization-commit'
import { canEditLensMarkdown, lensMarkdownOptions, serializeLensMarkdown } from './lens-markdown'

it('preserves page links, citation atoms and notes when editing a multilingual Lens page', () => {
  const source = '근거 [^c1] [[entity/abc|회사]] [World](loupist:world)\n\n## My Notes\n비공개\n'
  expect(canEditLensMarkdown(source)).toBe(true)
  const editor = new Editor({ element: null, ...lensMarkdownOptions(source) })
  try {
    expect(editor.state.doc.firstChild?.child(1).type.name).toBe('lensCitation')
    expect(editor.state.doc.firstChild?.child(3).type.name).toBe('markdownDocLink')
    const refs = {
      baseCanonicalRef: { current: editor.getMarkdown() },
      originalSourceRef: { current: source },
      lastCommittedMarkdownRef: { current: source }
    }
    editor.view.dispatch(editor.state.tr.insertText('New ', 1))
    expect(commitRichMarkdownSerialization(editor, refs, serializeLensMarkdown).markdown).toBe(
      'New 근거 [^c1] [[entity/abc|회사]] [World](loupist:world)\n\n## My Notes\n비공개\n'
    )
  } finally {
    editor.destroy()
  }
})
