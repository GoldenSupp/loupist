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
  Settings,
  Trash2
} from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import type { InvestmentModel } from './investment-context'
import {
  useConnectedKnowledgeSources,
  type ConnectedKnowledgeSource,
  type KnowledgeSourcePreset
} from './investment-view-prefs'
import { ChatDraft, SessionChoices } from './SessionChoices'

type PresetMeta = {
  preset: KnowledgeSourcePreset
  icon: typeof NotebookPen
  title: (t: (k: string, d: string) => string) => string
  description: (t: (k: string, d: string) => string) => string
  placeholder: (t: (k: string, d: string) => string) => string
}

const SOURCE_PRESETS: readonly PresetMeta[] = [
  {
    preset: 'obsidian',
    icon: NotebookPen,
    title: (t) => t('investment.sources.obsidian.title', 'Obsidian Vault'),
    description: (t) =>
      t('investment.sources.obsidian.desc', 'Local Markdown research notes, tags, and backlinks.'),
    placeholder: (t) =>
      t('investment.sources.obsidian.example', '~/Documents/Obsidian/ResearchVault')
  },
  {
    preset: 'neo4j',
    icon: Network,
    title: (t) => t('investment.sources.neo4j.title', 'Neo4j / Graph DB'),
    description: (t) =>
      t('investment.sources.neo4j.desc', 'Supply-chain & entity relationship database via MCP.'),
    placeholder: (t) => t('investment.sources.neo4j.example', 'bolt://localhost:7687')
  },
  {
    preset: 'rag',
    icon: FolderSearch,
    title: (t) => t('investment.sources.rag.title', 'Local RAG / Folder'),
    description: (t) =>
      t('investment.sources.rag.desc', 'Search filings, transcripts, and PDFs in a local folder.'),
    placeholder: (t) => t('investment.sources.rag.example', '~/Research/Filings')
  },
  {
    preset: 'mcp',
    icon: Plug,
    title: (t) => t('investment.sources.mcp.title', 'Custom MCP Server'),
    description: (t) =>
      t('investment.sources.mcp.desc', 'Connect any external knowledge tool configured in MCP.'),
    placeholder: (t) => t('investment.sources.mcp.example', 'knowledge-mcp')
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
  const [sources, setSources] = useConnectedKnowledgeSources()
  const [menuOpen, setMenuOpen] = useState(openConnectMenuOnMount)
  const [draftPreset, setDraftPreset] = useState<KnowledgeSourcePreset | null>(null)
  const [draftName, setDraftName] = useState('')
  const [draftLocation, setDraftLocation] = useState('')
  const [pickingAgentFor, setPickingAgentFor] = useState<ConnectedKnowledgeSource | null>(null)
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)

  const beginPreset = (preset: KnowledgeSourcePreset): void => {
    const meta = presetMeta(preset)
    setMenuOpen(false)
    setDraftPreset(preset)
    setDraftName(meta.title(t))
    setDraftLocation('')
    setPickingAgentFor(null)
    setSelectedSessionId(null)
  }

  const saveDraft = (): void => {
    if (!draftPreset || !draftName.trim()) {
      return
    }
    const nextItem: ConnectedKnowledgeSource = {
      id: `src-${Date.now()}`,
      preset: draftPreset,
      name: draftName.trim(),
      location: draftLocation.trim(),
      status: draftLocation.trim() ? 'configured' : 'draft'
    }
    setSources([...sources, nextItem])
    setDraftPreset(null)
    setDraftName('')
    setDraftLocation('')
  }

  const removeSource = (id: string): void => {
    setSources(sources.filter((item) => item.id !== id))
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
          <Badge variant="secondary">
            <Check className="mr-1 size-3" />
            {t('investment.sources.defaultBadge', 'Default')}
          </Badge>
        </div>

        {sources.map((source) => {
          const meta = presetMeta(source.preset)
          const Icon = meta.icon
          return (
            <div
              key={source.id}
              className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium text-foreground">{source.name}</span>
                    <Badge variant="outline">{meta.title(t)}</Badge>
                  </div>
                  {source.location ? (
                    <p className="truncate font-mono text-2xs text-muted-foreground">
                      {source.location}
                    </p>
                  ) : (
                    <p className="text-2xs text-muted-foreground">
                      {t('investment.sources.needsSetup', 'Setup path or MCP binding pending')}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setPickingAgentFor(source)
                    setSelectedSessionId(model.sessions[0]?.id ?? null)
                  }}
                >
                  <MessagesSquare className="size-3.5" />
                  {t('investment.sources.setupWithAi', 'Setup with AI')}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-label={t('investment.sources.remove', 'Remove')}
                  onClick={() => removeSource(source.id)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          )
        })}
      </div>

      {draftPreset && activeMeta ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium text-foreground">{activeMeta.title(t)}</p>
            <Button type="button" size="xs" variant="ghost" onClick={() => setDraftPreset(null)}>
              {t('investment.cancel', 'Cancel')}
            </Button>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="grid gap-1 text-2xs text-muted-foreground">
              {t('investment.sources.nameLabel', 'Display name')}
              <Input
                value={draftName}
                maxLength={80}
                onChange={(e) => setDraftName(e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-2xs text-muted-foreground">
              {t('investment.sources.locationLabel', 'Path, URL, or MCP server')}
              <Input
                value={draftLocation}
                placeholder={activeMeta.placeholder(t)}
                maxLength={240}
                onChange={(e) => setDraftLocation(e.target.value)}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" disabled={!draftName.trim()} onClick={saveDraft}>
              {t('investment.sources.saveSource', 'Add source')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const pending: ConnectedKnowledgeSource = {
                  id: `src-${Date.now()}`,
                  preset: draftPreset,
                  name: draftName.trim() || activeMeta.title(t),
                  location: draftLocation.trim(),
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
