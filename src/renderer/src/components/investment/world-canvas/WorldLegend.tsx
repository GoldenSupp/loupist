import { AlertTriangle, ChartNoAxesColumn, Diamond } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { worldRoleColors, worldRoleLabels, type WorldRole } from './world-canvas-roles'

export function WorldLegend({
  roles,
  contested
}: {
  roles: ReadonlyMap<string, WorldRole>
  contested: boolean
}) {
  const t = useTranslate()
  const roleNames = worldRoleLabels(t)
  return (
    <div className="hidden flex-wrap items-center gap-3 rounded-xl border bg-card/95 px-3 py-2.5 text-2xs text-card-foreground shadow-xs @xl:flex">
      {[...new Set(roles.values())].sort().map((role) => (
        <span key={role} className="inline-flex items-center gap-1.5">
          <span style={{ color: `var(${worldRoleColors[role]})` }}>
            {role === 'figures' ? (
              <ChartNoAxesColumn className="size-3.5" />
            ) : role === 'connector' ? (
              <Diamond className="size-2.5 fill-current" />
            ) : (
              <span
                className={
                  role === 'counterpart'
                    ? 'block size-2 rounded-full border-2 border-current'
                    : 'block size-2 rounded-full bg-current'
                }
              />
            )}
          </span>
          {roleNames[role]}
        </span>
      ))}
      {contested && (
        <span className="inline-flex items-center gap-1 text-status-warning-text">
          <AlertTriangle className="size-3" />
          {t('investment.worldCanvas.contestedLabel', 'Contested')}
        </span>
      )}
    </div>
  )
}
