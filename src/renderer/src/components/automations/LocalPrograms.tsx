import { useEffect, useRef, useState } from 'react'
import { Folder, Plus, Terminal } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { Button } from '../ui/button'
import { AddProgramDialog, labels } from './ProgramForm'
import { LocalProgramRow, programWorkspaceInfo } from './LocalProgramRow'
import { SecuritySurface } from '../ui/security-surface'
import type { ProgramGroup } from './workspace-automation-scope'
import type { Context } from '../investment/investment-context'

type Props = {
  scope: Context | null
  link?: { workspace: string; id?: string }
  groups: ProgramGroup[]
  agent: TuiAgent
  query: string
  hasAgentAutomations: boolean
}

export function LocalPrograms({ scope, link, groups, agent, query, hasAgentAutomations }: Props) {
  const t = useTranslate()
  const [addingWorkspace, setAddingWorkspace] = useState<{
    workspace: string
    name: string
  } | null>(null)

  const normalizedQuery = query.trim().toLowerCase()
  const activeWorkspaceKey = scope?.host === 'local' ? scope.workspace : undefined
  const activeGroup = activeWorkspaceKey
    ? groups.find((group) => group.workspace === activeWorkspaceKey)
    : undefined
  const activeWorkspaceName = activeGroup
    ? (scope?.workspaceName ??
      programWorkspaceInfo(activeGroup.workspace)?.name ??
      activeGroup.workspace)
    : undefined
  const settled = groups.every((group) => group.items !== undefined || group.failed)
  const section = useRef<HTMLElement>(null)
  const linked = link && !normalizedQuery && activeWorkspaceKey === link.workspace && settled
  const selected = linked && activeGroup?.items?.find((item) => item.id === link.id)
  useEffect(() => {
    if (linked && !selected) {
      section.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [linked, selected])
  if (!groups.length) {
    return null
  }
  const filteredGroups = groups.map((group) => {
    const items = group.items?.filter((p) =>
      [p.name, p.command, ...p.args, ...(p.targets ?? []).map((target) => target.id)]
        .join(' ')
        .toLowerCase()
        .includes(normalizedQuery)
    )
    return { group, items }
  })
  const visibleGroups = filteredGroups.filter(
    ({ group, items }) => group.failed || Boolean(items?.length)
  )
  const visibleCount = filteredGroups.reduce((sum, entry) => sum + (entry.items?.length ?? 0), 0)
  const totalCount = groups.reduce((sum, group) => sum + (group.items?.length ?? 0), 0)
  const compactHeaderOnly =
    hasAgentAutomations &&
    totalCount === 0 &&
    !normalizedQuery &&
    !groups.some((group) => group.failed)
  const showEmptyRow = !compactHeaderOnly && visibleGroups.length === 0 && settled
  const hasBody = visibleGroups.length > 0 || showEmptyRow

  return (
    <>
      <SecuritySurface>
        <section
          ref={section}
          data-local-programs=""
          className="overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-xs"
        >
          <div
            className={cn(
              'flex flex-wrap items-center justify-between gap-3 px-4 py-3.5',
              hasBody && 'border-b border-border/60'
            )}
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2">
                <Terminal className="size-4 shrink-0 text-muted-foreground" />
                <h3 className="text-sm font-semibold text-card-foreground">
                  {t('investment.programs.title', 'My code')}
                </h3>
                {settled ? (
                  <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-muted px-1.5 text-2xs font-medium tabular-nums text-muted-foreground">
                    {visibleCount}
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">
                {t(
                  'investment.programs.hint',
                  'Runs locally while the app is open. Review code before starting.'
                )}
              </p>
            </div>
            {activeGroup && activeWorkspaceName ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setAddingWorkspace({
                    workspace: activeGroup.workspace,
                    name: activeWorkspaceName
                  })
                }
              >
                <Plus className="size-3.5" />
                {t('investment.programs.add', 'Add program')}
              </Button>
            ) : null}
          </div>

          {linked && link.id && !selected && !activeGroup?.failed ? (
            <p role="status" className="px-4 py-2 text-xs text-muted-foreground">
              {t(
                'investment.programs.missing',
                'This program is no longer registered in this workspace.'
              )}
            </p>
          ) : null}
          {showEmptyRow ? (
            <div className="flex flex-wrap items-center gap-2 px-4 py-3.5 text-xs text-muted-foreground">
              {activeWorkspaceName ? (
                <span className="inline-flex min-w-0 items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 font-medium text-foreground">
                  <Folder className="size-3 shrink-0 text-muted-foreground" />
                  <span className="truncate">{activeWorkspaceName}</span>
                </span>
              ) : null}
              <span>
                {normalizedQuery
                  ? t('investment.programs.searchEmpty', 'No local programs match your search.')
                  : t(
                      'investment.programs.empty',
                      'No local programs registered in this workspace yet.'
                    )}
              </span>
            </div>
          ) : visibleGroups.length > 0 ? (
            <div className="divide-y divide-border/60">
              {visibleGroups.map(({ group, items }) => {
                const isActiveScoped = activeWorkspaceKey === group.workspace
                const workspaceName =
                  (isActiveScoped ? scope?.workspaceName : undefined) ??
                  programWorkspaceInfo(group.workspace)?.name ??
                  group.workspace
                const showWorkspaceHeader = groups.length > 1 || !isActiveScoped
                return (
                  <div key={group.workspace} className="min-w-0 divide-y divide-border/60">
                    {showWorkspaceHeader ? (
                      <div className="flex items-center gap-1.5 bg-muted/30 px-4 py-1.5 text-2xs font-medium text-muted-foreground">
                        <Folder className="size-3 shrink-0" />
                        <span className="truncate">{workspaceName}</span>
                      </div>
                    ) : null}
                    {group.failed ? (
                      <p role="alert" className="px-4 py-3 text-xs text-destructive">
                        {labels(t).failed}
                      </p>
                    ) : null}
                    {items?.map((p) => (
                      <LocalProgramRow
                        key={p.revision}
                        p={p}
                        selected={isActiveScoped && selected === p}
                        workspace={group.workspace}
                        agent={agent}
                      />
                    ))}
                  </div>
                )
              })}
            </div>
          ) : null}
        </section>
      </SecuritySurface>
      <AddProgramDialog
        open={addingWorkspace !== null}
        onOpenChange={(open) => {
          if (!open) {
            setAddingWorkspace(null)
          }
        }}
        selector={addingWorkspace ? `id:${addingWorkspace.workspace}` : ''}
        workspaceName={addingWorkspace?.name}
      />
    </>
  )
}
