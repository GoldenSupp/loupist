import { useId, useState } from 'react'
import { Check } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import {
  activePlots,
  plotStyle,
  plotStyles,
  studyColors,
  type StudyInstance,
  type StudyPlotStyle
} from '../../../../shared/chart-compute'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { Slider } from '../ui/slider'
import { fieldLabel } from './chart-studies'
import { studyColor } from './chart-viewport'

export function PlotColor({
  label,
  value,
  onChange
}: {
  label: string
  value: string
  onChange: (color: string) => void
}) {
  const t = useTranslate()
  const id = useId()
  const [custom, setCustom] = useState('')
  const valid = /^#?[\da-f]{6}$/i.test(custom)
  return (
    <Popover
      onOpenChange={(open) => {
        if (open) {
          setCustom(value.startsWith('#') ? value : '')
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button size="icon-toolbar" variant="outline" type="button" aria-label={label}>
          <span className="size-4 rounded-sm border" style={{ background: studyColor(value) }} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-52">
        <div className="space-y-3 p-3">
          <div className="grid grid-cols-5 gap-1">
            {studyColors.map((color, index) => (
              <Button
                key={color}
                size="icon-toolbar"
                variant="ghost"
                type="button"
                aria-label={t('investment.study.swatch', 'Color {{number}}', { number: index + 1 })}
                aria-pressed={color === value}
                onClick={() => {
                  setCustom('')
                  onChange(color)
                }}
              >
                <span
                  className="flex size-6 items-center justify-center rounded-md border"
                  style={{ background: studyColor(color) }}
                >
                  {color === value && (
                    <Check className="rounded-full bg-background text-foreground" />
                  )}
                </span>
              </Button>
            ))}
          </div>
          <div className="space-y-2">
            <Label htmlFor={id}>{t('investment.study.customColor', 'Custom color')}</Label>
            <Input
              id={id}
              variant="code"
              density="compact"
              placeholder={t('investment.study.hex', 'Hex (#RRGGBB)')}
              value={custom}
              onChange={(e) => {
                const next = e.target.value.trim()
                setCustom(next)
                if (/^#?[\da-f]{6}$/i.test(next)) {
                  onChange(next.startsWith('#') ? next : `#${next}`)
                }
              }}
              maxLength={7}
              aria-invalid={!!custom && !valid}
            />
            {!!custom && !valid && (
              <p className="text-xs text-destructive">
                {t('investment.study.needHex', 'Enter six hexadecimal digits.')}
              </p>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function StyleChoice<T extends string>({
  label,
  value,
  options,
  onChange
}: {
  label: string
  value: T
  options: readonly T[]
  onChange: (choice: T) => void
}) {
  const t = useTranslate()
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        const match = options.find((option) => option === next)
        if (match) {
          onChange(match)
        }
      }}
    >
      <SelectTrigger size="xs" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option} value={option}>
            {fieldLabel(t, option[0].toUpperCase() + option.slice(1))}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function ChartStudyStyle({
  study,
  update
}: {
  study: StudyInstance
  update: (key: string, patch: StudyPlotStyle) => void
}) {
  const t = useTranslate()
  return (
    <div className="divide-y">
      {activePlots(study).map((plot) => {
        const style = plotStyle(study, plot)
        const label = study.origin.kind === 'script' ? plot.label : fieldLabel(t, plot.label)
        const change = (patch: StudyPlotStyle) => update(plot.key, patch)
        const isLine =
          plot.kind === 'hline' ||
          (plot.kind === 'plot' && ['line', 'stepline', 'area'].includes(style.plotStyle))
        return (
          <div key={plot.key} className="space-y-2 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <Label className="mr-auto">
                <Checkbox
                  checked={style.visible}
                  onCheckedChange={(v) => change({ visible: v === true })}
                />
                {label}
              </Label>
              <PlotColor
                label={t('investment.study.plotColor', '{{plot}} color', { plot: label })}
                value={style.color}
                onChange={(color) => change({ color })}
              />
              {style.downColor && (
                <PlotColor
                  label={t('investment.study.downColor', '{{plot}} falling color', { plot: label })}
                  value={style.downColor}
                  onChange={(downColor) => change({ downColor })}
                />
              )}
              {plot.kind === 'plot' && (
                <StyleChoice
                  label={t('investment.study.shape', '{{plot}} type', { plot: label })}
                  options={plotStyles}
                  value={style.plotStyle}
                  onChange={(plotStyle) => change({ plotStyle })}
                />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isLine && (
                <StyleChoice
                  label={t('investment.study.stroke', '{{plot}} line style', { plot: label })}
                  options={['solid', 'dashed', 'dotted'] as const}
                  value={style.lineStyle}
                  onChange={(lineStyle) => change({ lineStyle })}
                />
              )}
              {(plot.kind === 'plot' || plot.kind === 'hline') && style.plotStyle !== 'columns' && (
                <StyleChoice
                  label={t('investment.study.width', '{{plot}} width', { plot: label })}
                  options={['1 px', '2 px', '3 px', '4 px']}
                  value={`${style.lineWidth} px`}
                  onChange={(v) => change({ lineWidth: Number(v[0]) })}
                />
              )}
              <div className="ml-auto flex min-w-40 items-center justify-end gap-2 text-2xs text-muted-foreground">
                <span>{t('investment.study.opacity', 'Opacity')}</span>
                <Slider
                  className="w-20"
                  thumbLabels={[
                    t('investment.study.plotOpacity', '{{plot}} opacity', { plot: label })
                  ]}
                  min={0}
                  max={100}
                  step={1}
                  value={[Math.round(style.opacity * 100)]}
                  onValueChange={([v]) => change({ opacity: v / 100 })}
                />
                <span className="w-9 text-right font-mono tabular-nums">
                  {Math.round(style.opacity * 100)}%
                </span>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
