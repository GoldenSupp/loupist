import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { WorldStorageState } from '../../../../shared/world-processing'
import { Button } from '../ui/button'

export function WorldSetup({
  workspace,
  state,
  retry
}: {
  workspace: string
  state: WorldStorageState | 'remote'
  retry?: () => void
}) {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  async function enable() {
    const api = window.api?.loupist
    if (!api) {
      setFailed(true)
      return
    }
    setBusy(true)
    setFailed(false)
    try {
      await api.control({
        selector: `id:${workspace}`,
        domain: 'knowledge',
        action: 'initializeWorld'
      })
      retry?.()
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }
  const message =
    state === 'remote'
      ? t('investment.worldCanvas.localOnly', 'Open a local workspace to use World and Lens.')
      : state === 'missing-binary'
        ? t(
            'investment.worldCanvas.missingBinary',
            'World and Lens are missing or damaged. Reinstall Loupist to use them.'
          )
        : state === 'disabled'
          ? t(
              'investment.worldCanvas.storageDisabled',
              'World and Lens are turned off for this project.'
            )
          : state === 'setup-required'
            ? t(
                'investment.worldCanvas.setupHint',
                'Save facts and financial records on this device for this project and profile.'
              )
            : t(
                'investment.worldCanvas.storageError',
                'World and Lens could not open your records.'
              )
  return (
    <div className="space-y-2 text-xs">
      <p>{message}</p>
      {state === 'setup-required' ? (
        <Button size="sm" disabled={busy} onClick={() => void enable()}>
          {t('investment.worldCanvas.setupAction', 'Enable World and Lens')}
        </Button>
      ) : state === 'unavailable' && retry ? (
        <Button size="sm" variant="outline" onClick={retry}>
          {t('investment.worldCanvas.retry', 'Retry')}
        </Button>
      ) : null}
      {failed && (
        <p role="alert" className="text-destructive">
          {t('investment.worldCanvas.setupFailed', 'Could not enable World and Lens. Try again.')}
        </p>
      )}
    </div>
  )
}
