import { useEffect, useId, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { acceptsWorkspaceSignal } from '../../../../shared/automations/workspace-signal'
import type { Automation } from '../../../../shared/automations/automation-definition'
import type { ChartSignalLink } from '../../../../shared/chart'
import { listAutomationsForTarget } from '../automations/hosts/automation-host-client'
import { Label } from '../ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'

export type SignalChoice = Pick<ChartSignalLink, 'key' | 'automationId'>

export function ChartSignalSettings({
  workspace,
  outputs,
  tf,
  value,
  change
}: {
  workspace: string
  outputs: { key: string; label: string }[]
  tf: string
  value?: SignalChoice | null
  change: (value: SignalChoice | null) => void
}) {
  const t = useTranslate()
  const signalId = useId()
  const targetId = useId()
  const [key, setKey] = useState(value?.key ?? outputs[0].key)
  const [targets, setTargets] = useState<Automation[] | null>()
  useEffect(() => {
    let active = true
    void listAutomationsForTarget({ kind: 'local' }).then(
      (items) => {
        if (active) {
          setTargets(items.filter((item) => acceptsWorkspaceSignal(item, workspace)))
        }
      },
      () => {
        if (active) {
          setTargets(null)
        }
      }
    )
    return () => {
      active = false
    }
  }, [workspace])
  const selected = targets?.find((item) => item.id === value?.automationId)
  return (
    <div className="space-y-3 py-3">
      <div className="space-y-2">
        <Label htmlFor={signalId} variant="dialog-field">
          {t('investment.study.signal', 'Signal')}
        </Label>
        <Select
          value={key}
          onValueChange={(next) => {
            setKey(next)
            if (value) {
              change({ key: next, automationId: value.automationId })
            }
          }}
        >
          <SelectTrigger id={signalId} size="sm" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {outputs.map((plot) => (
              <SelectItem key={plot.key} value={plot.key}>
                {plot.label || plot.key}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor={targetId} variant="dialog-field">
          {t('investment.study.signalTarget', 'Run an Agent Automation')}
        </Label>
        <Select
          value={value?.automationId ?? 'off'}
          onValueChange={(id) => change(id === 'off' ? null : { key, automationId: id })}
        >
          <SelectTrigger id={targetId} size="sm" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="off">{t('investment.study.signalOff', 'Off')}</SelectItem>
            {value && !selected && (
              <SelectItem value={value.automationId} disabled>
                {targets === undefined
                  ? t('investment.study.signalLoading', 'Loading automations…')
                  : t('investment.study.signalMissing', 'Paused or unavailable')}
              </SelectItem>
            )}
            {targets?.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {targets === null ? (
          <p className="text-xs text-destructive">
            {t(
              'investment.study.signalError',
              'Could not load automations. Reopen settings to retry.'
            )}
          </p>
        ) : (
          targets?.length === 0 && (
            <p className="text-xs text-muted-foreground">
              {t(
                'investment.study.signalEmpty',
                'Enable an Agent Automation that runs in this existing workspace to link it here.'
              )}
            </p>
          )
        )}
      </div>
      {selected && (
        <p className="max-h-24 overflow-y-auto rounded-md border p-2 text-xs whitespace-pre-wrap wrap-anywhere scrollbar-sleek">
          {selected.prompt}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {t(
          'investment.study.signalHelp',
          'When the signal switches on at the close of a new {{tf}} bar, the agent can run once every five minutes. Each run can count toward model usage. Scheduled runs continue. Editing the script disconnects it.',
          { tf }
        )}
      </p>
    </div>
  )
}
