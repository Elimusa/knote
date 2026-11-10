import type { IpcResult, MegalithApi } from './preload/types'
import { tauriApi } from './tauri-api'

export function api(): MegalithApi {
  return tauriApi
}

export class IpcError extends Error {
  readonly code: string
  readonly params?: Record<string, string | number>

  constructor(code: string, message: string, params?: Record<string, string | number>) {
    super(message)
    this.name = 'IpcError'
    this.code = code
    this.params = params
  }
}

export async function unwrap<T>(p: Promise<IpcResult<T>>): Promise<T> {
  const r = await p
  if (!r.ok) {
    throw new IpcError(r.error.code, r.error.message, r.error.params)
  }
  return r.data
}
