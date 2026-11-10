import type { CustomTheme, ThemeSeed } from './preload/types'
import { t } from './i18n'

export const SEED_PICKER_FIELDS: Array<[keyof ThemeSeed, string]> = [
  ['bg', 'theme.seed.bg'],
  ['text', 'theme.seed.text'],
  ['border', 'theme.seed.border'],
  ['primary', 'theme.seed.primary'],
  ['info', 'theme.seed.info'],
  ['warn', 'theme.seed.warn'],
  ['danger', 'theme.seed.danger'],
  ['success', 'theme.seed.success']
]

export const THEMES: Array<{ id: string; nameKey: string; seeds: ThemeSeed }> = [
  {
    id: 'dark', nameKey: 'theme.dark',
    seeds: { primary: '#2f81f7', bg: '#0d1117', text: '#e6edf3', border: '#30363d', info: '#58a6ff', danger: '#f85149', success: '#3fb950', warn: '#d29922', radius: 8, reduceMotion: false }
  },
  {
    id: 'light', nameKey: 'theme.light',
    seeds: { primary: '#0969da', bg: '#ffffff', text: '#1f2328', border: '#d0d7de', info: '#2188ff', danger: '#cf222e', success: '#1a7f37', warn: '#9a6700', radius: 8, reduceMotion: false }
  },
  {
    id: 'forest', nameKey: 'theme.forest',
    seeds: { primary: '#2ea36f', bg: '#0e1512', text: '#e3ede7', border: '#2e3d35', info: '#56d4dd', danger: '#f85149', success: '#56d364', warn: '#d29922', radius: 8, reduceMotion: false }
  },
  {
    id: 'dusk', nameKey: 'theme.dusk',
    seeds: { primary: '#8957e5', bg: '#12101a', text: '#ece8f4', border: '#352e46', info: '#79b8ff', danger: '#f85149', success: '#3fb950', warn: '#d29922', radius: 10, reduceMotion: false }
  }
]

export function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim())
  if (!m) return null
  const n = parseInt(m[1] as string, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
function rgbToHex(r: number, g: number, b: number): string {
  const h = (v: number): string => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
  return '#' + h(r) + h(g) + h(b)
}
function mix(a: string, b: string, f: number): string {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  if (!ca || !cb) return a
  return rgbToHex(ca[0] + (cb[0] - ca[0]) * f, ca[1] + (cb[1] - ca[1]) * f, ca[2] + (cb[2] - ca[2]) * f)
}
function rgba(hex: string, alpha: number): string {
  const c = hexToRgb(hex)
  return c ? 'rgba(' + c.join(',') + ',' + alpha + ')' : hex
}
export function lum(hex: string): number {
  const c = hexToRgb(hex)
  return c ? 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] : 0
}
function hueRotate(hex: string, deg: number): string {
  const c = hexToRgb(hex)
  if (!c) return hex
  const [r0, g0, b0] = [c[0] / 255, c[1] / 255, c[2] / 255]
  const max = Math.max(r0, g0, b0)
  const min = Math.min(r0, g0, b0)
  let h = 0
  const l = (max + min) / 2
  const d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  if (d !== 0) {
    if (max === r0) h = (((g0 - b0) / d) % 6)
    else if (max === g0) h = (b0 - r0) / d + 2
    else h = (r0 - g0) / d + 4
    h *= 60
  }
  h = (h + deg + 360) % 360
  const k = (n: number): number => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return rgbToHex(f(0) * 255, f(8) * 255, f(4) * 255)
}

export function deriveMap(s: ThemeSeed): Record<string, string> {
  const dark = lum(s.bg) < 128
  const toward = dark ? '#ffffff' : '#000000'
  const t1 = dark ? 0.045 : 0.035
  const t2 = dark ? 0.09 : 0.07
  const t3 = dark ? 0.13 : 0.1
  const r = Number(s.radius) || 0
  return {
    'color-scheme': dark ? 'dark' : 'light',
    '--bg': s.bg,
    '--bg-elev': mix(s.bg, toward, t1),
    '--bg-elev-2': mix(s.bg, toward, t2),
    '--bg-hover': mix(s.bg, toward, t3),
    '--border': s.border,
    '--border-soft': mix(s.border, s.bg, 0.45),
    '--text': s.text,
    '--text-muted': mix(s.text, s.bg, 0.42),
    '--text-dim': mix(s.text, s.bg, 0.6),
    '--accent': s.primary,
    '--accent-hover': mix(s.primary, dark ? '#ffffff' : '#000000', 0.16),
    '--accent-soft': rgba(s.primary, 0.15),
    '--accent-border': rgba(s.primary, 0.35),
    '--accent-glow': rgba(s.primary, 0.25),
    '--accent-2': hueRotate(s.primary, 45),
    '--danger': s.danger,
    '--success': s.success,
    '--warn': s.warn,
    '--info': s.info,
    '--warn-soft': rgba(s.warn, 0.07),
    '--warn-border': rgba(s.warn, 0.28),
    '--shadow': dark ? '0 8px 24px rgba(0,0,0,0.45)' : '0 8px 24px ' + rgba(s.text, 0.14),
    '--shadow-sm': dark ? '0 2px 8px rgba(0,0,0,0.3)' : '0 2px 8px ' + rgba(s.text, 0.1),
    '--radius': r + 'px',
    '--radius-sm': Math.max(2, r - 4) + 'px',
    '--radius-lg': r + 4 + 'px'
  }
}

export function presetSeeds(id: string): ThemeSeed {
  const th = THEMES.find((x) => x.id === id) ?? THEMES[0]
  return Object.assign({}, (th as { id: string; nameKey: string; seeds: ThemeSeed }).seeds)
}
export function customTheme(customThemes: CustomTheme[], id: string): CustomTheme | null {
  return customThemes.find((x) => x.id === id) ?? null
}
export function activeSeeds(themeId: string, customThemes: CustomTheme[]): ThemeSeed {
  const c = customTheme(customThemes, themeId)
  return c ? Object.assign({}, c.seeds) : presetSeeds(themeId)
}
export function effectiveMap(themeId: string, customThemes: CustomTheme[]): Record<string, string> {
  return deriveMap(activeSeeds(themeId, customThemes))
}
export function isCustomTheme(themeId: string, customThemes: CustomTheme[]): boolean {
  return customTheme(customThemes, themeId) != null
}
export function activeName(themeId: string, customThemes: CustomTheme[]): string {
  const c = customTheme(customThemes, themeId)
  if (c) return c.name
  const th = THEMES.find((x) => x.id === themeId)
  return th ? t(th.nameKey) : t('theme.dark')
}
export function newThemeId(customThemes: CustomTheme[]): string {
  let id = ''
  do {
    id = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0')
  } while (customThemes.some((x) => x.id === id) || THEMES.some((x) => x.id === id))
  return id
}
export function swatchOf(s: ThemeSeed): [string, string, string] {
  const dark = lum(s.bg) < 128
  return [s.bg, mix(s.bg, dark ? '#ffffff' : '#000000', dark ? 0.09 : 0.07), s.primary]
}

let styleEl: HTMLStyleElement | null = null
function themeStyleEl(): HTMLStyleElement {
  if (!styleEl) {
    styleEl = document.getElementById('knote-custom-theme') as HTMLStyleElement | null
    if (!styleEl) {
      styleEl = document.createElement('style')
      styleEl.id = 'knote-custom-theme'
      document.head.appendChild(styleEl)
    }
  }
  return styleEl
}
export function applyTheme(themeId: string, customThemes: CustomTheme[]): void {
  const map = effectiveMap(themeId, customThemes)
  const css = ':root{\n' + Object.entries(map).map(([k, v]) => '  ' + k + ': ' + v + ';').join('\n') + '\n}'
  const reduceMotion = !!activeSeeds(themeId, customThemes).reduceMotion
  themeStyleEl().textContent = reduceMotion
    ? css + '\n*,*::before,*::after{transition:none!important;animation:none!important}'
    : css
}

export function toHex(v: unknown): string {
  const s = String(v ?? '').trim()
  const m = /^#?([0-9a-f]{6})$/i.exec(s)
  if (m) return '#' + (m[1] as string).toLowerCase()
  const rgb = s.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/)
  if (rgb) {
    const h = (n: string): string => (+n).toString(16).padStart(2, '0')
    return '#' + h(rgb[1] as string) + h(rgb[2] as string) + h(rgb[3] as string)
  }
  return '#000000'
}
