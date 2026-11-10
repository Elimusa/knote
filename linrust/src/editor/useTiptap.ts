import { onMount, onCleanup, createSignal, type Accessor } from 'solid-js'
import { Editor, type EditorOptions } from '@tiptap/core'

export interface UseTiptapResult {
  ref: (el: HTMLDivElement) => void
  ed: Accessor<Editor | null>
  rev: Accessor<number>
}

export function useTiptap(options: Partial<Omit<EditorOptions, 'element'>>): UseTiptapResult {
  let inst: Editor | null = null
  let host: HTMLDivElement | null = null
  const [ed, setEd] = createSignal<Editor | null>(null)
  const [rev, setRev] = createSignal(0)

  const ref = (el: HTMLDivElement): void => {
    host = el
  }

  onMount(() => {
    if (!host) return
    inst = new Editor({ ...options, element: host })
    inst.on('transaction', () => setRev((n) => n + 1))
    setEd(inst)
  })

  onCleanup(() => {
    inst?.destroy()
    inst = null
    host = null
    setEd(null)
  })

  return { ref, ed, rev }
}
