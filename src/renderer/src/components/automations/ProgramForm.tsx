import { useState } from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { Definition } from '../../../../shared/rpc-contract/program-params'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Textarea } from '../ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'

export function labels(t: Translate) {
  return {
    paper: t('investment.programs.paper', 'Paper'),
    live: t('investment.programs.live', 'Live trading'),
    data: t('investment.programs.data', 'Data'),
    research: t('investment.programs.research', 'Research'),
    none: t('investment.programs.none', 'No label'),
    scheduled: t('investment.programs.scheduled', 'Scheduled'),
    daemon: t('investment.programs.daemon', 'Continuous'),
    running: t('investment.programs.running', 'Running'),
    waiting: t('investment.programs.waiting', 'Waiting'),
    stopped: t('investment.programs.stopped', 'Stopped'),
    modified: t('investment.programs.modified', 'Changed · Review required'),
    error: t('investment.programs.error', 'Error'),
    cancel: t('investment.programs.cancel', 'Cancel'),
    failed: t(
      'investment.programs.failed',
      'Could not complete this action. Check the program and workspace.'
    )
  }
}

export function ProgramForm({ selector, close }: { selector: string; close: () => void }) {
  const t = useTranslate()
  const words = labels(t)
  const [kind, setKind] = useState<Definition['kind']>('daemon')
  const [mode, setMode] = useState<Definition['mode']>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  return (
    <form
      className="grid gap-3 rounded-xl border p-4 text-xs"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          close()
        }
      }}
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) {
          return
        }
        const data = new FormData(event.currentTarget)
        const read = (key: string) => String(data.get(key) ?? '').trim()
        setBusy(true)
        setError(false)
        void window.api
          .loupist!.programs({
            selector,
            program: 'register',
            definition: {
              name: read('name'),
              command: read('command'),
              cwd: read('cwd') || '.',
              args: read('args') ? read('args').split(/\r?\n/) : [],
              kind,
              mode,
              schedule: kind === 'scheduled' ? read('schedule') : undefined
            }
          })
          .then(close, () => {
            setBusy(false)
            setError(true)
          })
      }}
    >
      <label className="grid gap-1">
        {t('investment.programs.name', 'Name')}
        <Input autoFocus name="name" required maxLength={100} />
      </label>
      <div className="flex flex-wrap gap-3">
        <label className="grid grow gap-1">
          {t('investment.programs.kind', 'Execution')}
          <Select
            value={kind}
            onValueChange={(value) => setKind(value === 'scheduled' ? 'scheduled' : 'daemon')}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(['daemon', 'scheduled'] as const).map((key) => (
                <SelectItem value={key} key={key}>
                  {words[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="grid grow gap-1">
          {t('investment.programs.mode', 'Mode label')}
          <Select
            value={mode ?? 'none'}
            onValueChange={(value) =>
              setMode(
                value === 'live' || value === 'paper' || value === 'research' || value === 'data'
                  ? value
                  : undefined
              )
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(['none', 'paper', 'live', 'data', 'research'] as const).map((key) => (
                <SelectItem value={key} key={key}>
                  {words[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>
      {kind === 'scheduled' && (
        <label className="grid gap-1">
          {t('investment.programs.schedule', 'Local time · Cron or interval')}
          <Input
            required
            name="schedule"
            placeholder={t('investment.programs.scheduleExample', '*/5 * * * * or 5m')}
          />
        </label>
      )}
      <label className="grid gap-1">
        {t('investment.programs.command', 'Executable')}
        <Input
          name="command"
          placeholder={t('investment.programs.commandExample', 'Example · python3')}
          required
        />
      </label>
      <label className="grid gap-1">
        {t('investment.programs.args', 'Arguments · One per line')}
        <Textarea
          name="args"
          placeholder={t('investment.programs.argsExample', 'Example · collector.py')}
          variant="code"
        />
      </label>
      <label className="grid gap-1">
        {t('investment.programs.cwd', 'Working folder in this workspace')}
        <Input name="cwd" defaultValue="." />
      </label>
      <p className="text-muted-foreground">
        {t(
          'investment.programs.safety',
          'Keep secrets out of arguments and logs. Mode labels do not change what the code does.'
        )}
      </p>
      {error && (
        <p role="alert" className="text-destructive">
          {t('investment.programs.invalid', 'Check the name, executable, folder and schedule.')}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={close}>
          {words.cancel}
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          {t('investment.programs.save', 'Save stopped draft')}
        </Button>
      </div>
    </form>
  )
}
