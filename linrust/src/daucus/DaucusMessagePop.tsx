import { For, Show, type JSX } from 'solid-js'
import { Info, Check, TriangleAlert, X } from '../icon'
import { daucusMessages, daucusDismissMessage } from './store'
import type { DaucusMessageKind } from './types'

function popIcon(kind: DaucusMessageKind): JSX.Element {
  if (kind === 'success') return <Check />
  if (kind === 'warn') return <TriangleAlert />
  if (kind === 'error') return <X />
  return <Info />
}

export default function DaucusMessagePop() {
  return (
    <div class="daucus-pop">
      <For each={daucusMessages()}>
        {(m) => (
          <div class={'daucus-pop-item ' + m.kind} role="status">
            <span class="daucus-pop-ico">{popIcon(m.kind)}</span>
            <Show when={m.text.includes('\n')} fallback={<span class="daucus-pop-text">{m.text}</span>}>
              <span class="daucus-pop-text multi">
                <For each={m.text.split('\n')}>{(line) => <span class="daucus-line">{line || '\u00A0'}</span>}</For>
              </span>
            </Show>
            <Show when={m.duration === 0}>
              <span class="daucus-pop-cl" onClick={() => daucusDismissMessage(m.id)}>
                ×
              </span>
            </Show>
          </div>
        )}
      </For>
    </div>
  )
}
