import { onMount, onCleanup, Show, type JSX } from 'solid-js'
import { TriangleAlert, OctagonAlert } from '../icon'
import type { DaucusKind } from './types'

export interface DaucusModalProps {
  title: string
  kind?: DaucusKind
  onClose: () => void
  children?: JSX.Element
  footer?: JSX.Element
  closable?: boolean
  width?: number
  autofocus?: HTMLElement | undefined
}

function kindIcon(kind: DaucusKind): JSX.Element | undefined {
  if (kind === 'warn') return <TriangleAlert />
  if (kind === 'danger') return <OctagonAlert />
  return undefined
}

export default function DaucusModal(props: DaucusModalProps) {
  let bodyRef: HTMLDivElement | undefined

  function close(): void {
    if (props.closable === false) return
    props.onClose()
  }

  onMount(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    document.addEventListener('keydown', onKey)
    const first = props.autofocus ?? bodyRef?.querySelector<HTMLElement>('input, textarea, select')
    if (first) {
      first.focus()
      if (first instanceof HTMLInputElement || first instanceof HTMLTextAreaElement) first.select()
    }
    onCleanup(() => document.removeEventListener('keydown', onKey))
  })

  return (
    <div
      class="mask open"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div class="modal daucus-modal" style={{ width: `${props.width ?? 480}px` }}>
        <div class="modal-h">
          <h2>
            <Show when={props.kind != null && props.kind !== 'info'}>
              <span class={'daucus-ico ' + props.kind}>{kindIcon(props.kind as DaucusKind)}</span>
            </Show>
            {props.title}
          </h2>
          <Show when={props.closable !== false}>
            <div class="cl" onClick={close}>
              ×
            </div>
          </Show>
        </div>
        <div class="modal-b" ref={bodyRef}>
          {props.children}
        </div>
        <Show when={props.footer != null}>
          <div class="modal-f">{props.footer}</div>
        </Show>
      </div>
    </div>
  )
}
