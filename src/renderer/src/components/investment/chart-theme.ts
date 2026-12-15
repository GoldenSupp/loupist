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
export function style(chart: Chart, node: HTMLElement, line: boolean) {
  const { up, down, ink, muted, grid, bg, blue, amber } = colors(node)
  const direction = { upColor: up, downColor: down, noChangeColor: muted }
  const axis = {
    axisLine: { color: grid },
    tickLine: { color: grid },
    tickText: { color: muted, family: 'Geist', size: 11 }
  }
  const priceLabel = { color: bg, family: axis.tickText.family, paddingLeft: 8, paddingRight: 8 }
  const cross = {
    line: { color: muted },
    text: { ...priceLabel, backgroundColor: ink, borderColor: ink }
  }
  const old = chart.getStyles().indicator
  chart.overrideYAxis({
    paneId: 'candle_pane',
    createTicks: ({ defaultTicks }) => {
      // The chart rounds axis labels to the symbol precision, even between adjacent prices.
      const repeated = defaultTicks.some(
        (tick, i) => i > 0 && tick.text === defaultTicks[i - 1].text
      )
      return repeated
        ? defaultTicks.map((tick) => ({ ...tick, text: String(tick.value) }))
        : defaultTicks
    }
  })
  chart.overrideXAxis({
    createTicks: ({ defaultTicks, bounding }) =>
      defaultTicks.filter(({ coord, text }) => {
        const halfWidth = Math.ceil((text.length * axis.tickText.size) / 3) + 2
        return coord >= halfWidth && coord + halfWidth <= bounding.width
      })
  })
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
      type: line ? 'area' : 'candle_solid',
      area: {
        value: 'close',
        smooth: false,
        lineColor: blue,
        backgroundColor: [
          { offset: 0, color: 'transparent' },
          { offset: 1, color: `color-mix(in srgb, ${blue} 18%, transparent)` }
        ],
        point: {
          show: true,
          animation: false,
          color: blue,
          radius: 3,
          rippleColor: `color-mix(in srgb, ${blue} 16%, transparent)`
        }
      },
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
        high: { show: !line, color: muted },
        low: { show: !line, color: muted },
        last: {
          ...direction,
          compareRule: line ? 'previous_close' : 'current_open',
          text: priceLabel
        }
      }
    },
    indicator: {
      ohlc: direction,
      tooltip: {
        showRule: 'follow_cross',
        title: { color: ink, family: 'Geist' },
        legend: { color: muted, family: 'Geist' }
      },
      bars: old.bars.map((s) => ({ ...s, ...direction })),
      lines: old.lines.map((s, i) => ({ ...s, color: [blue, amber, muted][i % 3] }))
    }
  })
}
