import { createSignal } from 'solid-js'
import { zhCN } from './i18n/zh-CN'
import { en } from './i18n/en'
import { fr } from './i18n/fr'
import { ru } from './i18n/ru'

export type Locale = 'zh-CN' | 'en' | 'fr' | 'ru'

export const LOCALES: readonly Locale[] = ['zh-CN', 'en', 'fr', 'ru'] as const

export const LOCALE_LABEL: Record<Locale, string> = {
  'zh-CN': '简体中文',
  en: 'English',
  fr: 'Français',
  ru: 'Русский'
}

export type Params = Record<string, string | number>
export type Entry = string | ((p: Params) => string)
export type Dict = Record<string, Entry>

const DICTS: Record<Locale, Dict> = { 'zh-CN': zhCN, en, fr, ru }

const FALLBACK: Locale = 'zh-CN'

const [locale, setLocaleSignal] = createSignal<Locale>('zh-CN')

export function normalizeLocale(lang: string | null | undefined): Locale {
  if (!lang) return FALLBACK
  const s = lang.toLowerCase()
  if (s.startsWith('zh')) return 'zh-CN'
  if (s.startsWith('fr')) return 'fr'
  if (s.startsWith('ru')) return 'ru'
  return 'en'
}

export function setLocale(lang: string): void {
  setLocaleSignal(normalizeLocale(lang))
  if (typeof document !== 'undefined') document.documentElement.lang = locale()
}

export function getLocale(): Locale {
  return locale()
}

function interpolate(s: string, p: Params): string {
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in p ? String(p[k]) : m))
}

export function t(key: string, params?: Params): string {
  const dict = DICTS[locale()] ?? DICTS[FALLBACK]
  const e = dict[key] ?? DICTS[FALLBACK][key]
  if (e == null) return key
  const raw = typeof e === 'function' ? e(params ?? {}) : e
  return params ? interpolate(raw, params) : raw
}

export function errText(e: unknown, fallbackMessage?: string): string {
  const code = (e as { code?: string } | null)?.code
  const params = (e as { params?: Params } | null)?.params
  const msg = fallbackMessage ?? (e instanceof Error ? e.message : String(e))
  if (!code) return msg
  const key = `err.${code}`
  const dict = DICTS[locale()] ?? DICTS[FALLBACK]
  if (dict[key] == null && DICTS[FALLBACK][key] == null) return `${code} · ${msg}`
  return t(key, params)
}
