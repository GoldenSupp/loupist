import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useState } from 'react'
import {
  Check,
  Database,
  FolderSearch,
  MessagesSquare,
  Network,
  NotebookPen,
  Plug,
  Plus,
  Settings
} from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { ConnectorControls, ImportFile, ImportReview } from './ImportReview'
import { AccessControls, FolderNotes, useWorkspaceData } from './WorkspaceData'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import type { InvestmentModel } from './investment-context'
import type { ConnectedKnowledgeSource, KnowledgeSourcePreset } from './investment-view-prefs'
import { ChatDraft, SessionChoices } from './SessionChoices'
import { ChatKnowledgeSettingsControl } from './ChatKnowledgeSettingsControl'
import { WorldProcessingSettingsControl } from './world-processor/WorldProcessingSettingsControl'

type PresetMeta = {
  preset: KnowledgeSourcePreset
  icon: typeof NotebookPen
  title: (t: (k: string, d: string) => string) => string
  description: (t: (k: string, d: string) => string) => string
}

const SOURCE_PRESETS: readonly PresetMeta[] = [
  {
    preset: 'obsidian',
    icon: NotebookPen,
    title: (t) => t('investment.sources.obsidian.title', 'Obsidian Vault / Markdown folder'),
    description: (t) =>
      t('investment.sources.obsidian.desc', 'Local Markdown research notes, tags, and backlinks.')
  },
  {
    preset: 'obsidian-mcp',
    icon: Plug,
    title: (t) => t('investment.sources.obsidianMcp', 'Obsidian MCP'),
    description: (t) =>
      t('investment.sources.nativeMcp', 'Configure a native MCP server and assign this workspace.')
  },
  {
    preset: 'notion',
    icon: Plug,
    title: (t) => t('investment.sources.notion', 'Notion MCP'),
    description: (t) =>
      t('investment.sources.nativeMcp', 'Configure a native MCP server and assign this workspace.')
  },
  {
    preset: 'neo4j',
    icon: Network,
    title: (t) => t('investment.sources.neo4j.title', 'Neo4j / Graph DB'),
    description: (t) =>
      t('investment.sources.neo4j.desc', 'Supply-chain & entity relationship database via MCP.')
  },
  {
    preset: 'rag',
    icon: FolderSearch,
    title: (t) => t('investment.sources.rag.title', 'Local RAG / MCP'),
    description: (t) => t('investment.sources.rag.desc', 'Connect a retrieval service through MCP.')
  },
  {
    preset: 'mcp',
    icon: Plug,
    title: (t) => t('investment.sources.mcp.title', 'Custom MCP Server'),
    description: (t) =>
      t('investment.sources.mcp.desc', 'Connect any external knowledge tool configured in MCP.')
  }
]

function presetMeta(preset: KnowledgeSourcePreset): PresetMeta {
  return SOURCE_PRESETS.find((item) => item.preset === preset) ?? SOURCE_PRESETS[0]
}

export function KnowledgeSourcesPanel({
  model,
  openConnectMenuOnMount = false
}: {
  model: InvestmentModel
  openConnectMenuOnMount?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const data = useWorkspaceData(
    model.scope.host === 'local' ? model.scope.workspace : '',
    'knowledge'
  )
  const settings = () => {
    openSettingsTarget({ pane: 'mcp-servers', repoId: null })
    openSettingsPage()
  }
  const [menuOpen, setMenuOpen] = useState(openConnectMenuOnMount)
  const [draftPreset, setDraftPreset] = useState<KnowledgeSourcePreset | null>(null)
  const [pickingAgentFor, setPickingAgentFor] = useState<ConnectedKnowledgeSource | null>(null)
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)

  const beginPreset = (preset: KnowledgeSourcePreset): void => {
    setMenuOpen(false)
    setDraftPreset(preset)
    setPickingAgentFor(null)
    setSelectedSessionId(null)
  }

  const saveDraft = () => {
    if (draftPreset === 'obsidian') {
      void data.run(async () =>
        data.api?.knowledge({
          selector: data.selector,
          action: 'connect',
          preset: 'obsidian',
          requestId: createNonSecureContextUuid()
        })
      )
    } else {
      settings()
    }
    setDraftPreset(null)
  }

  const activeSession = model.sessions.find((s) => s.id === selectedSessionId)
  const activeMeta = draftPreset ? presetMeta(draftPreset) : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {t(
            'investment.sources.intro',
            'World & Lens runs built in. Add Obsidian vaults, graph databases, folders, or MCP sources.'
          )}
        </p>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              openSettingsTarget({ pane: 'mcp-servers', repoId: null })
              openSettingsPage()
            }}
          >
            <Settings className="size-3.5" />
            {t('investment.sources.mcpSettings', 'MCP settings')}
          </Button>
          <Popover open={menuOpen} onOpenChange={setMenuOpen}>
            <PopoverTrigger asChild>
              <Button type="button" size="sm" variant="default">
                <Plus className="size-3.5" />
                {t('investment.sources.connectButton', 'Connect source')}
              </Button>
            </PopoverTrigger>
            <PopoverContent tone="panel" align="end" className="w-72">
              <div className="space-y-1 p-1.5 text-xs">
                {SOURCE_PRESETS.map((item) => {
                  const Icon = item.icon
                  return (
                    <button
                      key={item.preset}
                      type="button"
                      onClick={() => beginPreset(item.preset)}
                      className="flex w-full items-start gap-2.5 rounded-sm px-2.5 py-2 text-left hover:bg-accent"
                    >
                      <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0">
                        <span className="block font-medium text-foreground">{item.title(t)}</span>
                        <span className="block text-2xs text-muted-foreground">
                          {item.description(t)}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {data.workspace && (
        <div className="space-y-2">
          <ImportFile data={data} />
          {data.hub?.imports?.map((ticket) => (
            <ImportReview key={ticket.id} data={data} ticket={ticket} />
          ))}
        </div>
      )}
      <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between gap-3 px-3.5 py-3 text-xs">
          <div className="flex min-w-0 items-center gap-2.5">
            <Database className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <p className="font-medium text-foreground">
                {t('investment.sources.builtinTitle', 'World & Lens')}
              </p>
              <p className="truncate text-2xs text-muted-foreground">
                {t(
                  'investment.sources.builtinDesc',
                  'Built-in workspace entity graph, citations, and analytical lenses.'
                )}
              </p>
            </div>
          </div>
          {data.hub?.native && (
            <Badge variant="secondary">
              <Check className="mr-1 size-3" />
              {t('investment.sources.defaultBadge', 'Default')}
            </Badge>
          )}
        </div>

        {(() => {
          const externalSources =
            data.hub?.sources.filter((source) => source.kind !== 'builtin') ?? []
          if (data.hub && externalSources.length === 0) {
            return (
              <p className="px-3.5 py-3 text-xs text-muted-foreground">
                {t(
                  'investment.sources.emptyExternalHint',
                  'No external folders or MCP servers connected yet. Connect an Obsidian vault, local folder, or MCP source when needed.'
                )}
              </p>
            )
          }
          return externalSources.map((source) =>
            source.kind === 'markdown' ? (
              <FolderNotes key={source.id} source={source} data={data} />
            ) : (
              <div
                key={source.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 text-xs"
              >
                <span className="truncate font-medium">{source.name}</span>
                {source.kind === 'mcp' && <ConnectorControls source={source} data={data} />}
                <Badge variant="secondary">{source.status}</Badge>
              </div>
            )
          )
        })()}
      </div>
      {model.scope.host === 'local' ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-3.5 text-xs">
          <WorldProcessingSettingsControl workspace={model.scope.workspace} />
          <ChatKnowledgeSettingsControl workspace={model.scope.workspace} />
        </div>
      ) : null}
      <AccessControls data={data} settings={settings} />
      {draftPreset && activeMeta ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium text-foreground">{activeMeta.title(t)}</p>
            <Button type="button" size="xs" variant="ghost" onClick={() => setDraftPreset(null)}>
              {t('investment.cancel', 'Cancel')}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={data.busy || (!data.api && draftPreset === 'obsidian')}
              onClick={saveDraft}
            >
              {draftPreset === 'obsidian'
                ? t('investment.sources.choose', 'Choose folder')
                : t('investment.sources.mcpSettings', 'MCP settings')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const pending: ConnectedKnowledgeSource = {
                  id: `src-${Date.now()}`,
                  preset: draftPreset,
                  name: activeMeta.title(t),
                  location: '',
                  status: 'draft'
                }
                setPickingAgentFor(pending)
                setSelectedSessionId(model.sessions[0]?.id ?? null)
              }}
            >
              <MessagesSquare className="size-3.5" />
              {t('investment.sources.askAiSetup', 'Configure with AI')}
            </Button>
          </div>
        </div>
      ) : null}

      {pickingAgentFor ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium text-foreground">
              {t('investment.sources.aiSetupTitle', 'Prepare setup for {{name}}', {
                name: pickingAgentFor.name
              })}
            </p>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => {
                setPickingAgentFor(null)
                setSelectedSessionId(null)
              }}
            >
              {t('investment.close', 'Close')}
            </Button>
          </div>
          {!activeSession ? (
            <SessionChoices
              sessions={model.sessions}
              choose={setSelectedSessionId}
              cancel={() => setPickingAgentFor(null)}
            />
          ) : (
            <ChatDraft
              model={model}
              session={activeSession}
              text={t(
                'investment.sources.aiSetupPrompt',
                'Help me connect my {{preset}} knowledge source ({{location}}) as a read-only source or MCP server. Explain required steps and permissions clearly without requesting secrets or modifying files until approved.',
                {
                  preset: presetMeta(pickingAgentFor.preset).title(t),
                  location: pickingAgentFor.location || 'path TBD'
                }
              )}
            />
          )}
        </div>
      ) : null}
    </div>
  )
}
