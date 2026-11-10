import { createSignal } from 'solid-js'
import type {
  DaucusAlertOptions,
  DaucusFormOptions,
  DaucusFormResult,
  DaucusConfirmOptions,
  DaucusMessageItem,
  DaucusMessageKind,
  DaucusRequest,
  DaucusRequestKind
} from './types'

const [queue, setQueue] = createSignal<DaucusRequest[]>([])
let seq = 0

export function daucusCurrent(): DaucusRequest | null {
  return queue()[0] ?? null
}

function push(kind: DaucusRequestKind, opts: object): Promise<unknown> {
  const id = ++seq
  return new Promise((resolve) => {
    setQueue((prev) => [...prev, { id, kind, resolve, [kind]: opts } as DaucusRequest])
  })
}

export function daucusClose(id: number, value: unknown): void {
  const req = queue().find((r) => r.id === id)
  if (!req) return
  setQueue((prev) => prev.filter((r) => r.id !== id))
  req.resolve(value)
}

export function daucusAlert(opts: DaucusAlertOptions): Promise<void> {
  return push('alert', opts) as Promise<void>
}

export function daucusConfirm(opts: DaucusConfirmOptions): Promise<boolean> {
  return push('confirm', opts) as Promise<boolean>
}

export function daucusForm(opts: DaucusFormOptions): Promise<DaucusFormResult> {
  return push('form', opts) as Promise<DaucusFormResult>
}

const [messages, setMessages] = createSignal<DaucusMessageItem[]>([])
let msgSeq = 0
const timers = new Map<number, ReturnType<typeof setTimeout>>()

export const DAUCUS_MESSAGE_DEFAULT_MS = 2200

export function daucusMessage(
  text: string,
  kind: DaucusMessageKind = 'info',
  duration: number = DAUCUS_MESSAGE_DEFAULT_MS
): number {
  const id = ++msgSeq
  setMessages((prev) => [...prev, { id, text, kind, duration }])
  if (duration > 0) {
    timers.set(
      id,
      setTimeout(() => daucusDismissMessage(id), duration)
    )
  }
  return id
}

export function daucusDismissMessage(id: number): void {
  const t = timers.get(id)
  if (t) {
    clearTimeout(t)
    timers.delete(id)
  }
  setMessages((prev) => prev.filter((m) => m.id !== id))
}

export { messages as daucusMessages }

export function daucusToast(text: string, isErr = false): number {
  return daucusMessage(text, isErr ? 'error' : 'info')
}

export function daucusClearMessages(): void {
  for (const t of timers.values()) clearTimeout(t)
  timers.clear()
  setMessages([])
}
