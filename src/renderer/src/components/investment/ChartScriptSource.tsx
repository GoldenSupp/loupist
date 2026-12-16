import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useEffect, useState, type ReactNode } from 'react'
import Editor from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import { CircleAlert } from 'lucide-react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { isLinuxUserAgent } from '@/app-shell/platform/user-agent-platform'
import { monaco } from '@/lib/editor/monaco/monaco-setup'
import { monacoTypographyOptions } from '@/lib/editor/appearance/editor-typography'
import { useEditorTypography } from '@/lib/editor/appearance/use-editor-typography'
import { useMonacoTheme } from '@/lib/editor/appearance/use-monaco-theme'
import { MAX_TOKENIZATION_LINE_LENGTH } from '@/lib/monaco-languages/monarch-embed-entry-budget'
import { useLatestHandler } from '@/lib/use-latest-handler'
import type { ScriptDiagnostic } from '../../../../shared/chart-script/contracts'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { installMonacoEditorFindShortcut } from '../editor/commands/editor-shortcuts'
import { monacoFindOptions } from '../editor/monaco/monaco-find-options'
import { Button } from '../ui/button'
import { registerStudyScript, studyScriptId } from './chart-script-language'

function problemLabel(t: Translate, code: string) {
  switch (code) {
    case 'UNSUPPORTED_FEATURE':
      return t('investment.script.drawer.unsupported', 'Unsupported feature')
    case 'SYNTAX_ERROR':
      return t('investment.script.drawer.syntax', 'Syntax error')
    case 'TYPE_ERROR':
      return t('investment.script.drawer.type', 'Type mismatch')
    case 'INVALID_INPUT':
      return t('investment.script.drawer.invalid', 'Invalid input')
    case 'LIMIT_EXCEEDED':
      return t('investment.script.drawer.limit', 'Script limit reached')
    case 'GAS_LIMIT':
      return t('investment.script.drawer.complex', 'Reduce the number of calculations')
    default:
      return t('investment.script.drawer.failed', 'Script error')
  }
}

export function ChartScriptSource({
  source,
  onChange,
  disabled,
  diagnostic,
  status,
  agent
}: {
  source: string
  onChange: (source: string) => void
  disabled: boolean
  diagnostic?: ScriptDiagnostic
  status: ReactNode
  agent: ReactNode
}) {
  const t = useTranslate()
  const theme = useMonacoTheme()
  const typography = useEditorTypography()
  const selectionClipboard = useAppStoreKey(
    'settings',
    (settings) => settings?.primarySelectionMiddleClickPaste
  )
  const [modelPath] = useState(() => `inmemory://loupist-study/${createNonSecureContextUuid()}`)
  const change = useLatestHandler((value?: string) => onChange(value ?? ''))
  const [mounted, setMounted] = useState<editor.IStandaloneCodeEditor>()
  const problem = diagnostic ? problemLabel(t, diagnostic.code) : ''
  useEffect(() => {
    const model = mounted?.getModel()
    if (!model) {
      return
    }
    if (!diagnostic) {
      monaco.editor.setModelMarkers(model, studyScriptId, [])
      return
    }
    const { line, col, message } = diagnostic
    const at = model.validatePosition({ lineNumber: line, column: col })
    const endColumn = model.getWordAtPosition(at)?.endColumn ?? at.column + 1
    monaco.editor.setModelMarkers(model, studyScriptId, [
      {
        startLineNumber: at.lineNumber,
        endLineNumber: at.lineNumber,
        startColumn: at.column,
        endColumn: Math.max(endColumn, at.column + 1),
        severity: monaco.MarkerSeverity.Error,
        message: `${problem} · ${message}`
      }
    ])
  }, [mounted, diagnostic, problem])

  return (
    <>
      <div className="code-editor-colors relative h-[clamp(10rem,21vh,18rem)] border-y bg-editor-surface">
        <div className="absolute inset-0">
          <Editor
            path={modelPath}
            defaultLanguage={studyScriptId}
            defaultValue={source}
            theme={theme}
            saveViewState={false}
            loading={t('investment.script.drawer.loading', 'Loading editor…')}
            beforeMount={registerStudyScript}
            onChange={change}
            onMount={(instance) => {
              setMounted(instance)
              const cleanup = installMonacoEditorFindShortcut(instance)
              instance.onDidDispose(cleanup)
            }}
            options={{
              ...monacoTypographyOptions(typography),
              ariaLabel: t('investment.script.drawer.editor', 'Study Script editor'),
              readOnly: disabled,
              automaticLayout: true,
              dropIntoEditor: { enabled: false },
              links: false,
              find: monacoFindOptions,
              wordBasedSuggestions: 'currentDocument',
              maxTokenizationLineLength: MAX_TOKENIZATION_LINE_LENGTH,
              lineNumbersMinChars: 3,
              minimap: { enabled: false },
              padding: { top: 8, bottom: 8 },
              scrollBeyondLastLine: false,
              scrollbar: { alwaysConsumeMouseWheel: false },
              selectionClipboard: selectionClipboard ?? isLinuxUserAgent(),
              stickyScroll: { enabled: false },
              tabSize: 2,
              wordWrap: 'on'
            }}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1 text-xs">
        <div className="min-w-44 flex-1 wrap-anywhere" role="status">
          {diagnostic ? (
            <div className="flex items-start gap-1.5 text-destructive">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <div>
                <Button
                  type="button"
                  size="inlineText"
                  variant="destructive-link"
                  onClick={() => {
                    const position = { lineNumber: diagnostic.line, column: diagnostic.col }
                    mounted?.revealPositionInCenterIfOutsideViewport(position)
                    mounted?.setPosition(position)
                    mounted?.focus()
                  }}
                >
                  {t('investment.script.drawer.where', 'Line {{line}}:{{col}}', {
                    line: diagnostic.line,
                    col: diagnostic.col
                  })}
                </Button>
                {' · '}
                {problem}
                {' · '}
                {diagnostic.message}
              </div>
            </div>
          ) : (
            status
          )}
        </div>
        <div className="ml-auto">{agent}</div>
      </div>
    </>
  )
}
