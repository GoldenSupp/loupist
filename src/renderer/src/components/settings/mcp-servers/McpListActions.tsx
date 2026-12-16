import React from 'react'
import { Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useMountedRef } from '@/hooks/useMountedRef'
import type { McpServerView } from '@/runtime/mcp-servers/mcp-servers-client'
import type { McpServersState } from './use-mcp-servers'

export function McpListActions({
  servers,
  state: { refreshing, checkingProblems: checking, refresh, checkProblems }
}: {
  state: McpServersState
  servers: readonly McpServerView[]
}): React.JSX.Element {
  const busy = refreshing || checking
  const t = useTranslate()
  const mounted = useMountedRef()
  const check = async () => {
    const result = await checkProblems(servers.map((server) => server.id))
    if (!mounted.current) {
      return
    }
    if (!result) {
      toast.error(t('settings.mcpServers.checkFailed', 'Could not check connections.'))
    } else if (!Object.keys(result).length) {
      toast.message(t('settings.mcpServers.noIssues', 'No connection issues reported.'))
    }
  }

  return (
    <div className="flex flex-wrap justify-end gap-1">
      {servers.length > 0 && servers.length <= 256 ? (
        <Button variant="ghost" size="xs" disabled={busy} onClick={() => void check()}>
          {checking ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {t('settings.mcpServers.checkAll', 'Start and check enabled servers')}
        </Button>
      ) : null}
      <Button variant="ghost" size="xs" disabled={busy} onClick={refresh}>
        <RefreshCw className={busy && !checking ? 'size-3.5 animate-spin' : 'size-3.5'} />
        {t('settings.mcpServers.refresh', 'Refresh')}
      </Button>
    </div>
  )
}
