import { For, createMemo } from 'solid-js'

export interface DaucusTextProps {
  text: string
  class?: string
}

export default function DaucusText(props: DaucusTextProps) {
  const lines = createMemo(() => props.text.split('\n'))
  return (
    <div class={props.class ?? 'daucus-text'}>
      <For each={lines()}>{(line) => <div class="daucus-line">{line || '\u00A0'}</div>}</For>
    </div>
  )
}
