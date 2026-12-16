// @protected-copy scope=file
import { Bold, Heading2, Italic, List, Quote } from 'lucide-react'
import type { Editor } from '@tiptap/react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'

export function LensToolbar({
  editor,
  showSource
}: {
  editor: Editor | null
  showSource: () => void
}) {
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
