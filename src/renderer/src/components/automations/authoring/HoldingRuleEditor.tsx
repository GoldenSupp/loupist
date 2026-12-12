import React, { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import {
  holdingRule,
  type HoldingControl,
  type HoldingRule,
  type HoldingStatus
} from '../../../../../shared/automations/holding-rule'

export function HoldingRuleEditor(): React.JSX.Element {
  const t = useTranslate()
  const [rule, setRule] = useState<HoldingRule>({
    mode: 'program',
    minimum: 2,
    holdSeconds: 0,
    suppressSeconds: 0
  })
  const [status, setStatus] = useState<HoldingStatus>('offline')
  const [busy, setBusy] = useState(false)
  async function send(command: HoldingControl) {
    setBusy(true)
    try {
      setStatus((await window.api.automations.holdingRule(command)) ?? 'offline')
    } catch {
      setStatus('offline')
    }
    setBusy(false)
  }
  const states: Record<HoldingStatus, string> = {
    unsupported: t('holdingRule.unsupported', 'Disabled until local execution is qualified.'),
    offline: t('holdingRule.offline', 'Local host or target is offline.'),
    waiting: t('holdingRule.waiting', 'Waiting for a save and approval.'),
    review: t('holdingRule.review', 'Waiting for approval'),
    armed: t('holdingRule.armed', 'Watching for a new crossing'),
    holding: t('holdingRule.holding', 'Waiting for another qualifying save'),
    suppressed: t('holdingRule.suppressed', 'Repeat suppressed'),
    submitted: t('holdingRule.submitted', 'Chat request admitted'),
    notified: t('holdingRule.notified', 'Notification submitted'),
    verified: t('holdingRule.verified', 'Program result verified'),
    paused: t('holdingRule.paused', 'Paused. Approval is required again.'),
    stopped: t('holdingRule.stopped', 'Stopped'),
    gap: t('holdingRule.gap', 'Stopped after a missing revision'),
    late: t('holdingRule.late', 'Stopped after a late change'),
    refused: t('holdingRule.refused', 'Stopped because approval or access was lost'),
    uncertain: t('holdingRule.uncertain', 'Outcome unknown. Automatic retries are off.')
  }
  const title = t('holdingRule.title', 'Saved holdings rule')
  const modes: Record<HoldingRule['mode'], string> = {
    program: t('holdingRule.program', 'Check for negative quantities'),
    chat: t('holdingRule.chat', 'Existing chat'),
    continue: t('holdingRule.continue', 'Verified check → existing chat'),
    notify: t('holdingRule.notify', 'Local notification')
  }
  const limits = {
    minimum: t('holdingRule.minimum', 'Minimum positions'),
    holdSeconds: t('holdingRule.holdSeconds', 'Hold (seconds)'),
    suppressSeconds: t('holdingRule.suppressSeconds', 'Suppress repeats (seconds)')
  }
  return (
    <Dialog
      onOpenChange={(open) => {
        if (open) {
          void send({ action: 'status' })
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="mx-5 self-start">
          {title}
        </Button>
      </DialogTrigger>
      <DialogContent surface="security" scrollable>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {t(
              'holdingRule.approval',
              'Approve the project or standalone bot and each destination on the next save. Only confirmed saves count toward the hold. This session rule runs independently of schedules and expires when saved holdings close.'
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {(['program', 'chat', 'continue', 'notify'] as const).map((mode) => (
            <Button
              key={mode}
              type="button"
              variant={mode === rule.mode ? 'secondary' : 'outline'}
              aria-pressed={mode === rule.mode}
              onClick={() => setRule({ ...rule, mode })}
            >
              {modes[mode]}
            </Button>
          ))}
        </div>
        {(['minimum', 'holdSeconds', 'suppressSeconds'] as const).map((k) => (
          <Label key={k} className="flex items-center justify-between">
            {limits[k]}
            <Input
              className="w-24"
              type="number"
              min={k === 'minimum' ? 1 : 0}
              value={Number.isNaN(rule[k]) ? '' : rule[k]}
              onChange={(e) => setRule({ ...rule, [k]: e.target.valueAsNumber })}
            />
          </Label>
        ))}
        <p role="status" className="text-sm text-muted-foreground">
          {states[status]}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={busy || status === 'unsupported' || !holdingRule.safeParse(rule).success}
            onClick={() => void send({ action: 'stage', rule })}
          >
            {t('holdingRule.stage', 'Request approval on next save')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void send({ action: 'pause' })}
          >
            {t('holdingRule.pause', 'Pause')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void send({ action: 'stop' })}
          >
            {t('holdingRule.stop', 'Stop')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
