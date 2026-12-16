// @protected-copy scope=file
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import 'katex/dist/katex.min.css'
import '@/assets/rich-markdown-editor.css'
import {
  EditorContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  type NodeViewProps,
  type Editor
} from '@tiptap/react'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node } from '@tiptap/pm/model'
import { Bold, Heading2, Italic, List, Lock, Quote } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { split } from '../../../../shared/loupist/lens-sections'
import type { CitationSnapshot } from '../../../../shared/loupist/lens-page'
import { parseLoupistObjectLink } from '../../../../shared/loupist/object-link'
import { useRichMarkdownMenuController } from '../editor/rich-markdown/commands/useRichMarkdownMenuController'
import { RichMarkdownDocLinkMenu } from '../editor/rich-markdown/doc-links/RichMarkdownDocLinkMenu'
import {
  commitRow,
  syncDocLinkMenu
} from '../editor/rich-markdown/doc-links/rich-markdown-commands'
import { commitRichMarkdownSerialization } from '../editor/rich-markdown/document/rich-markdown-serialization-commit'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import {
  canEditLensMarkdown,
  lensMarkdownOptions,
  LensCitation,
  serializeLensMarkdown
} from './lens-markdown'

type LensPageEditorProps = {
  body: string
  readOnly: boolean
  pages?: { id: string; title: string; aliases?: string[] }[]
  citations?: CitationSnapshot[]
  onChange: (body: string) => void
  onCitation: (id: string) => void
  onLink: (url: string) => void
}

const wikiKey = (value: string) => value.normalize('NFKC').trim().toLowerCase()

const Sources = createContext<Pick<LensPageEditorProps, 'citations' | 'onCitation'> | null>(null)

function CitationChip({ node }: NodeViewProps) {
  const sources = useContext(Sources)
  const id = String(node.attrs.ref)
  const source = sources?.citations?.find((item) => item.id === id)
  return (
    <NodeViewWrapper as="sup" contentEditable={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="secondary-pill"
            size="inlineChip"
            className="mx-0.5 h-4 max-w-32 align-baseline"
            aria-label={source?.title ?? id}
            data-lens-citation={id}
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              sources?.onCitation(id)
            }}
          >
            <span className="truncate text-2xs">{id}</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {source
            ? [source.title, source.publishedAt?.slice(0, 10)].filter(Boolean).join(' · ')
            : id}
        </TooltipContent>
      </Tooltip>
    </NodeViewWrapper>
  )
}

const citationChip = LensCitation.extend({
  addNodeView: () => ReactNodeViewRenderer(CitationChip)
})

function noteBadges(doc: Node, template: HTMLElement | null, sections: ReturnType<typeof split>) {
  if (!template || !sections.length) {
    return DecorationSet.empty
  }
  const decorations: Decoration[] = []
  let heading = 0
  doc.forEach((node, pos) => {
    if (node.type.name === 'heading') {
      const section = sections[heading++]
      if (section?.owned && section.depth === node.attrs.level) {
        decorations.push(
          Decoration.widget(pos + node.nodeSize - 1, () => template.cloneNode(true), {
            key: 'notes',
            side: 1
          })
        )
      }
    }
  })
  // Setext and nested headings can differ from the store's section boundaries.
  return heading === sections.length ? DecorationSet.create(doc, decorations) : DecorationSet.empty
}

function LensToolbar({ editor, showSource }: { editor: Editor | null; showSource: () => void }) {
  const t = useTranslate()
  const tools = [
    {
      label: t('auto.components.editor.RichMarkdownToolbar.d34a2021c8', 'Heading 2'),
      icon: Heading2,
      run: () => editor?.chain().focus().toggleHeading({ level: 2 }).run()
    },
    {
      label: t('auto.components.editor.RichMarkdownToolbar.4f9e789fe0', 'Bold'),
      icon: Bold,
      run: () => editor?.chain().focus().toggleBold().run()
    },
    {
      label: t('auto.components.editor.RichMarkdownToolbar.6b4ccf9493', 'Italic'),
      icon: Italic,
      run: () => editor?.chain().focus().toggleItalic().run()
    },
    {
      label: t('auto.components.editor.RichMarkdownToolbar.5d1539e5a9', 'Bullet list'),
      icon: List,
      run: () => editor?.chain().focus().toggleBulletList().run()
    },
    {
      label: t('auto.components.editor.RichMarkdownToolbar.f6a51cb9af', 'Quote'),
      icon: Quote,
      run: () => editor?.chain().focus().toggleBlockquote().run()
    }
  ]
  return (
    <div className="flex flex-wrap items-center gap-0.5 text-muted-foreground">
      {tools.map(({ label, icon: Icon, run }) => (
        <Tooltip key={label}>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={label}
              onMouseDown={(event) => event.preventDefault()}
              onClick={run}
            >
              <Icon className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {label}
          </TooltipContent>
        </Tooltip>
      ))}
      <Button className="ml-auto" variant="ghost" size="xs" type="button" onClick={showSource}>
        {t('investment.lens.markdown', 'Markdown')}
      </Button>
    </div>
  )
}

function refreshWikiLinks(editor: Editor, isResolved: (target: string) => boolean) {
  const links = editor.storage.markdownDocLink
  if (links) {
    links.atomic = true
    links.isResolved = isResolved
    editor.view.dispatch(editor.state.tr.setMeta('docLinksUpdated', true))
  }
}

function LensRichMarkdownEditor({
  body,
  readOnly,
  pages,
  citations,
  onChange,
  onCitation,
  onLink,
  showSource
}: LensPageEditorProps & { showSource: () => void }) {
  const t = useTranslate()
  const root = useRef<HTMLDivElement>(null)
  const badge = useRef<HTMLSpanElement>(null)
  const ownedSections = useMemo(() => split(body).filter((section) => section.depth > 0), [body])
  const sources = useMemo(() => ({ citations, onCitation }), [citations, onCitation])
  const [options] = useState(() => lensMarkdownOptions(body, citationChip))
  const originalSourceRef = useRef(body)
  const baseCanonicalRef = useRef('')
  const lastCommittedMarkdownRef = useRef(body)
  const active = useRef<Editor | null>(null)
  const markdownDocuments = useMemo(
    () =>
      (pages ?? []).flatMap((page) =>
        [...new Set([page.title, ...(page.aliases ?? [])])].map((name) => ({
          filePath: `${page.id}#${name}`,
          relativePath: page.id,
          basename: page.id,
          name
        }))
      ),
    [pages]
  )
  const menu = useRichMarkdownMenuController({ markdownDocuments })
  const targetIds = useMemo(() => {
    const ids = new Map<string, string | null>()
    for (const page of pages ?? []) {
      for (const label of [page.id, page.title, ...(page.aliases ?? [])]) {
        const key = wikiKey(label)
        const existing = ids.get(key)
        ids.set(key, existing === undefined || existing === page.id ? page.id : null)
      }
    }
    return (target: string) => ids.get(wikiKey(target.split('#')[0]))
  }, [pages])
  function openPage(target: string) {
    const resolved = targetIds(target)
    const url = `loupist:lens/${resolved ?? wikiKey(target.split('#')[0])}`
    if (resolved === null) {
      toast.warning(
        t('investment.lens.ambiguousLink', 'Several pages match this link. Use the page ID.')
      )
    } else if (parseLoupistObjectLink(url)) {
      onLink(url)
    } else {
      toast.warning(t('investment.lens.missingLink', 'This page is unavailable.'))
    }
  }
  const editor = useEditor({
    ...options,
    immediatelyRender: false,
    editable: !readOnly,
    editorProps: {
      attributes: {
        class: 'rich-markdown-editor px-0! pt-3! pb-8! min-h-44! wrap-anywhere',
        'aria-label': t('investment.lens.documentBody', 'Page text')
      },
      decorations: ({ doc }) => noteBadges(doc, badge.current, ownedSections),
      handleDOMEvents: {
        keydown: (_view, event) => {
          if (
            event.key !== 'Enter' ||
            !(event.target instanceof HTMLElement) ||
            !event.target.dataset.docLinkTarget ||
            isImeOwnedKeyboardEvent(event)
          ) {
            return false
          }
          event.preventDefault()
          openPage(event.target.dataset.docLinkTarget)
          return true
        },
        click: (_view, event) => {
          const node =
            event.target instanceof Element
              ? event.target.closest<HTMLElement>('[data-doc-link-target],[data-lens-url]')
              : null
          if (!node) {
            return false
          }
          event.preventDefault()
          const { docLinkTarget, lensUrl } = node.dataset
          if (docLinkTarget) {
            openPage(docLinkTarget)
          } else if (lensUrl && parseLoupistObjectLink(lensUrl)) {
            onLink(lensUrl)
          }
          return true
        }
      },
      handleKeyDown(view, event) {
        const query = menu.docLinkMenuRef.current
        const rows = menu.filteredDocLinkRowsRef.current
        if (!query || !active.current || view.composing || isImeOwnedKeyboardEvent(event)) {
          return false
        }
        if (event.key === 'Escape') {
          menu.setDocLinkMenu(null)
        } else if (!rows.length) {
          return false
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          menu.setSelectedDocLinkIndex(
            (index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
          )
        } else if (event.key === 'Enter' || event.key === 'Tab') {
          commitRow(active.current, query, rows[menu.selectedDocLinkIndexRef.current] ?? rows[0])
        } else {
          return false
        }
        event.preventDefault()
        return true
      }
    },
    onSelectionUpdate: ({ editor: next }) =>
      syncDocLinkMenu(next, root.current, menu.setDocLinkMenu),
    onUpdate: ({ editor: next, transaction }) => {
      if (readOnly || !active.current || !transaction.docChanged) {
        return
      }
      syncDocLinkMenu(next, root.current, menu.setDocLinkMenu)
      const previous = lastCommittedMarkdownRef.current
      const result = commitRichMarkdownSerialization(
        next,
        { originalSourceRef, baseCanonicalRef, lastCommittedMarkdownRef },
        serializeLensMarkdown
      )
      if (result.didSerialize && result.markdown !== previous) {
        onChange(result.markdown)
      }
    }
  })
  useLayoutEffect(() => {
    if (!editor) {
      return
    }
    active.current = editor
    baseCanonicalRef.current = editor.getMarkdown()
    return () => {
      active.current = null
    }
  }, [editor])
  useLayoutEffect(() => {
    if (editor) {
      refreshWikiLinks(editor, (target) => !!targetIds(target))
    }
  }, [editor, targetIds])
  useLayoutEffect(() => {
    editor?.setEditable(!readOnly, false)
  }, [editor, readOnly])
  return (
    <div ref={root} className="min-w-0 [&_[data-doc-link-target]]:cursor-pointer">
      {!readOnly && <LensToolbar editor={editor} showSource={showSource} />}
      <div hidden>
        <Badge ref={badge} variant="compactMuted" className="ml-2 select-none align-middle">
          <Lock />
          {t('investment.lens.userOwned', 'User-owned')}
        </Badge>
      </div>
      <Sources value={sources}>
        <EditorContent editor={editor} />
      </Sources>
      {menu.docLinkMenu && !readOnly && (
        <RichMarkdownDocLinkMenu
          editor={editor}
          menu={menu.docLinkMenu}
          rows={menu.docLinkRows}
          totalMatches={menu.docLinkTotalMatches}
          selectedIndex={menu.selectedDocLinkIndex}
          onClose={() => menu.setDocLinkMenu(null)}
        />
      )}
    </div>
  )
}

export function LensPageEditor(props: LensPageEditorProps) {
  const t = useTranslate()
  const [source, setSource] = useState(() => !canEditLensMarkdown(props.body))
  if (!source) {
    return <LensRichMarkdownEditor {...props} showSource={() => setSource(true)} />
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        {t('investment.lens.markdown', 'Markdown')}
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            if (canEditLensMarkdown(props.body)) {
              setSource(false)
            } else {
              toast.warning(
                t(
                  'investment.lens.keepMarkdown',
                  'Use Markdown to keep all formatting on this page.'
                )
              )
            }
          }}
        >
          {t('investment.lens.richText', 'Rich text')}
        </Button>
      </div>
      <Textarea
        aria-label={t('investment.lens.documentBody', 'Page text')}
        variant="code"
        className="field-sizing-content min-h-64 resize-y"
        value={props.body}
        readOnly={props.readOnly}
        onChange={(event) => props.onChange(event.currentTarget.value)}
      />
    </div>
  )
}
