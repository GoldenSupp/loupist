import type { Chart } from 'klinecharts'
export function colors(node: HTMLElement) {
  const css = getComputedStyle(node)
  const token = (name: string) => css.getPropertyValue(`--${name}`).trim()
  return {
    up: token('status-success'),
    down: token('destructive'),
    ink: token('foreground'),
    muted: token('muted-foreground'),
    grid: token('border'),
    bg: token('background'),
    blue: token('chart-2'),
    amber: token('status-warning')
  }
}
export function style(chart: Chart, node: HTMLElement) {
  const { up, down, ink, muted, grid, bg, blue, amber } = colors(node)
  const direction = { upColor: up, downColor: down, noChangeColor: muted }
  const axis = {
    axisLine: { color: grid },
    tickLine: { color: grid },
    tickText: { color: muted, family: 'Geist', size: 11 }
  }
  const cross = {
    line: { color: muted },
    text: { color: bg, backgroundColor: ink, borderColor: ink, family: 'Geist' }
  }
  const old = chart.getStyles().indicator
  chart.setStyles({
    grid: {
      horizontal: { color: grid, style: 'solid' },
      vertical: { color: grid, style: 'solid' }
    },
    xAxis: axis,
    yAxis: axis,
    separator: { color: grid },
    crosshair: { horizontal: cross, vertical: cross },
    candle: {
      tooltip: { showRule: 'none' },
      bar: {
        ...direction,
        upBorderColor: up,
        downBorderColor: down,
        noChangeBorderColor: muted,
        upWickColor: up,
        downWickColor: down,
        noChangeWickColor: muted
      },
      priceMark: {
        high: { color: muted },
        low: { color: muted },
        last: { ...direction, text: { color: bg } }
      }
    },
    indicator: {
      ohlc: direction,
      tooltip: {
        title: { color: ink, family: 'Geist' },
        legend: { color: muted, family: 'Geist' }
      },
      bars: old.bars.map((s) => ({ ...s, ...direction })),
      lines: old.lines.map((s, i) => ({ ...s, color: [blue, amber, muted][i % 3] }))
    }
  })
}
