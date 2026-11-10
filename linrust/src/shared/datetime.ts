export function isoDay(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function todayIso(): string {
  return isoDay(new Date())
}

export function isIsoDay(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s)
}

export function parseIsoDay(s: string): Date | null {
  if (!isIsoDay(s)) return null
  const [y, m, d] = s.split('-').map(Number) as [number, number, number]
  const dt = new Date(y, m - 1, d)
  return Number.isNaN(dt.getTime()) ? null : dt
}

export function dayDiff(aIso: string, bIso: string): number | null {
  const a = parseIsoDay(aIso)
  const b = parseIsoDay(bIso)
  if (!a || !b) return null
  return Math.round((b.getTime() - a.getTime()) / 86400000)
}

export function relDay(iso: string, today = todayIso(), locale = 'zh-CN'): string {
  const dt = parseIsoDay(iso)
  if (!dt) return iso
  const diff = dayDiff(today, iso)
  if (diff === null) return iso
  if (diff >= -2 && diff <= 2) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(diff, 'day')
  }
  if (diff > 2 && diff <= 6) {
    return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(dt)
  }
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(dt)
}

export function hhmm(ts: number): string {
  const d = new Date(ts)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

export function fullStamp(ts: number): string {
  const d = new Date(ts)
  return `${isoDay(d)} ${hhmm(ts)}`
}

export function isHhmm(s: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(s)) return false
  const [h, m] = s.split(':').map(Number) as [number, number]
  return h >= 0 && h <= 23 && m >= 0 && m <= 59
}

export function weekdayName(d = new Date(), locale = 'zh-CN'): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(d)
}

export function weekdayShort(d = new Date(), locale = 'zh-CN'): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(d)
}

export function weekdayNarrow(d = new Date(), locale = 'zh-CN'): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'narrow' }).format(d)
}

export function monthDay(d: Date, locale = 'zh-CN'): string {
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(d)
}

export function monthLabel(d: Date, locale = 'zh-CN'): string {
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short' }).format(d)
}

export function fullDayLabel(d: Date, locale = 'zh-CN'): string {
  const ymd = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }).format(d)
  return `${ymd} · ${weekdayName(d, locale)}`
}
