export type WorldCanvasTheme = {
  background: string
  card: string
  cardHover: string
  muted: string
  foreground: string
  mutedForeground: string
  border: string
  borderStrong: string
  ring: string
  accent: string
  accentForeground: string
  edgeStroke: string
  edgeActiveStroke: string
  orbFill: string
  orbHubFill: string
  orbSupernodeFill: string
  orbRing: string
  labelBackdrop: string
  warning: string
  warningBg: string
  warningBorder: string
  warningText: string
  success: string
  successBg: string
  successBorder: string
  note: string
  destructive: string
  fontSans: string
  fontMono: string
  isDark: boolean
}

const DEFAULT_FONT_SANS =
  "'Geist', 'Apple SD Gothic Neo', 'Malgun Gothic', -apple-system, BlinkMacSystemFont, sans-serif"
const DEFAULT_FONT_MONO =
  "'SF Mono', SFMono-Regular, Menlo, Consolas, ui-monospace, 'Malgun Gothic', monospace"

function isUsableCanvasColor(value: string): boolean {
  const trimmed = value.trim()
  return Boolean(trimmed && trimmed !== 'none' && trimmed !== 'transparent')
}

function resolveCssColor(probe: HTMLElement | null, tokenVar: string, fallback: string): string {
  if (!probe) {
    return fallback
  }
  probe.style.color = tokenVar
  const resolved = getComputedStyle(probe).color.trim()
  return isUsableCanvasColor(resolved) ? resolved : fallback
}

/** Reads live theme CSS variables from `main.css` into Canvas2D-ready colors. */
export function readWorldCanvasTheme(element: HTMLElement): WorldCanvasTheme {
  const isDark =
    document.documentElement.classList.contains('dark') ||
    element.closest('.dark') !== null ||
    getComputedStyle(element).colorScheme === 'dark'

  const doc = element.ownerDocument
  const css = getComputedStyle(element)
  const rawSans = css.getPropertyValue('--app-font-family').trim()
  const rawMono = css.getPropertyValue('--font-mono').trim()

  const probe = doc.createElement('span')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.position = 'absolute'
  probe.style.visibility = 'hidden'
  probe.style.pointerEvents = 'none'
  element.appendChild(probe)

  try {
    return {
      background: resolveCssColor(probe, 'var(--background)', isDark ? '#0a0a0a' : '#ffffff'),
      card: resolveCssColor(probe, 'var(--card)', isDark ? '#171717' : '#ffffff'),
      cardHover: resolveCssColor(
        probe,
        'color-mix(in srgb, var(--accent) 45%, var(--card))',
        isDark ? '#242424' : '#f7f7f7'
      ),
      muted: resolveCssColor(probe, 'var(--muted)', isDark ? '#262626' : '#f5f5f5'),
      foreground: resolveCssColor(probe, 'var(--foreground)', isDark ? '#f0f0f0' : '#0a0a0a'),
      mutedForeground: resolveCssColor(
        probe,
        'var(--muted-foreground)',
        isDark ? '#acacac' : '#696969'
      ),
      border: resolveCssColor(probe, 'var(--border)', isDark ? 'rgba(255,255,255,0.1)' : '#e5e5e5'),
      borderStrong: resolveCssColor(
        probe,
        'color-mix(in srgb, var(--foreground) 22%, var(--border))',
        isDark ? 'rgba(255,255,255,0.24)' : '#c4c4c4'
      ),
      ring: resolveCssColor(probe, 'var(--ring)', isDark ? '#737373' : '#a1a1a1'),
      accent: resolveCssColor(probe, 'var(--accent)', isDark ? '#404040' : '#f5f5f5'),
      accentForeground: resolveCssColor(
        probe,
        'var(--accent-foreground)',
        isDark ? '#f0f0f0' : '#171717'
      ),
      edgeStroke: resolveCssColor(
        probe,
        'color-mix(in srgb, var(--muted-foreground) 45%, var(--border))',
        isDark ? 'rgba(255,255,255,0.26)' : 'rgba(10,10,10,0.22)'
      ),
      edgeActiveStroke: resolveCssColor(probe, 'var(--foreground)', isDark ? '#f0f0f0' : '#0a0a0a'),
      orbFill: resolveCssColor(
        probe,
        'color-mix(in srgb, var(--secondary) 78%, var(--card))',
        isDark ? '#1e1e1e' : '#f4f4f5'
      ),
      orbHubFill: resolveCssColor(
        probe,
        'color-mix(in srgb, var(--foreground) 14%, var(--card))',
        isDark ? '#2a2a2a' : '#e7e7ea'
      ),
      orbSupernodeFill: resolveCssColor(
        probe,
        'color-mix(in srgb, var(--foreground) 10%, var(--secondary))',
        isDark ? '#242424' : '#ececef'
      ),
      orbRing: resolveCssColor(
        probe,
        'color-mix(in srgb, var(--foreground) 34%, var(--border))',
        isDark ? 'rgba(255,255,255,0.28)' : 'rgba(10,10,10,0.26)'
      ),
      labelBackdrop: resolveCssColor(
        probe,
        'color-mix(in srgb, var(--background) 86%, transparent)',
        isDark ? 'rgba(10,10,10,0.86)' : 'rgba(255,255,255,0.86)'
      ),
      warning: resolveCssColor(probe, 'var(--status-warning)', isDark ? '#eab308' : '#ca8a04'),
      warningBg: resolveCssColor(
        probe,
        'var(--status-warning-background)',
        isDark ? 'rgba(234,179,8,0.12)' : 'rgba(202,138,4,0.1)'
      ),
      warningBorder: resolveCssColor(
        probe,
        'var(--status-warning-border)',
        isDark ? 'rgba(234,179,8,0.32)' : 'rgba(202,138,4,0.3)'
      ),
      warningText: resolveCssColor(
        probe,
        'var(--status-warning-text)',
        isDark ? '#eab308' : '#854d0e'
      ),
      success: resolveCssColor(probe, 'var(--status-success)', isDark ? '#86efac' : '#147638'),
      successBg: resolveCssColor(
        probe,
        'var(--status-success-background)',
        isDark ? 'rgba(134,239,172,0.12)' : 'rgba(20,118,56,0.1)'
      ),
      successBorder: resolveCssColor(
        probe,
        'var(--status-success-border)',
        isDark ? 'rgba(134,239,172,0.3)' : 'rgba(20,118,56,0.25)'
      ),
      note: resolveCssColor(probe, 'var(--callout-note)', isDark ? '#4493f8' : '#0969da'),
      destructive: resolveCssColor(probe, 'var(--destructive)', isDark ? '#ff6568' : '#e40014'),
      fontSans: rawSans ? `${rawSans}, 'Apple SD Gothic Neo', 'Malgun Gothic'` : DEFAULT_FONT_SANS,
      fontMono: rawMono || DEFAULT_FONT_MONO,
      isDark
    }
  } finally {
    probe.remove()
  }
}
