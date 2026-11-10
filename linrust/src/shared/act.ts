import type { ActRow, WebResult } from '../preload/types'

export function serializeAct(act: ActRow[] | string | null | undefined): string | null {
  if (act == null) return null
  if (typeof act === 'string') return act.length > 0 ? act : null
  if (act.length === 0) return null
  return JSON.stringify(act)
}

export function parseAct(raw: string | null | undefined): ActRow[] | string | null {
  if (raw == null || raw === '') return null
  if (!raw.startsWith('[')) return raw
  try {
    const arr = JSON.parse(raw) as unknown
    if (!Array.isArray(arr)) return raw
    const rows = arr.filter(isActRow)
    return rows.length > 0 ? rows : raw
  } catch {
    return raw
  }
}

function isActRow(x: unknown): x is ActRow {
  if (!x || typeof x !== 'object') return false
  const o = x as Record<string, unknown>
  return (
    o['v'] === 2 &&
    typeof o['key'] === 'string' &&
    typeof o['level'] === 'string' &&
    (o['params'] == null || typeof o['params'] === 'object')
  )
}

export function serializeWeb(web: WebResult | null | undefined): string | null {
  if (web == null) return null
  if (!Array.isArray(web.sources) || web.sources.length === 0) return null
  return JSON.stringify(web)
}

export function parseWeb(raw: string | null | undefined): WebResult | null {
  if (raw == null || raw === '') return null
  try {
    const o = JSON.parse(raw) as unknown
    return isWebResult(o) ? o : null
  } catch {
    return null
  }
}

function isWebResult(x: unknown): x is WebResult {
  if (!x || typeof x !== 'object') return false
  const o = x as Record<string, unknown>
  return (
    typeof o['query'] === 'string' &&
    Array.isArray(o['sources'])
  )
}
