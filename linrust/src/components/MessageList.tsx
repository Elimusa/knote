import { For, Show, createEffect, createSignal, on } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import type { Attachment, MessageRow } from '../preload/types'
import type { ActRow } from '../preload/types'
import { messages, streamingMsgId, streamText, streamReasoning, streamActs, openTab, api, unwrap } from '../store'
import { fullStamp, relDay, todayIso } from '../shared/datetime'
import { t, getLocale, errText } from '../i18n'
import { Paperclip, Image, Brain, Check, TriangleAlert, CircleX, Square, Globe } from '../icon'

const [attCache, setAttCache] = createSignal<Record<string, string>>({})

function attSrc(ref: string): string {
  return attCache()[ref] ?? ''
}

function loadAtt(ref: string, mime?: string): void {
  if (attCache()[ref]) return
  void (async () => {
    try {
      const { dataUrl } = await unwrap(api().attRead(ref, mime))
      setAttCache((p) => ({ ...p, [ref]: dataUrl }))
    } catch {
      setAttCache((p) => ({ ...p, [ref]: 'missing' }))
    }
  })()
}

function AttImg(props: { att: Attachment }) {
  const style = {
    width: '72px',
    height: '72px',
    'object-fit': 'cover' as const,
    'border-radius': '6px',
    border: '1px solid var(--border)'
  }
  const src = (): string => props.att.dataUrl ?? (props.att.ref ? attSrc(props.att.ref) : '')
  createEffect(() => {
    const r = props.att.ref
    if (r) loadAtt(r, props.att.mime)
  })
  return (
    <Show
      when={src() !== 'missing' && src() !== ''}
      fallback={
        <span class="att-missing" title={t('chat.attachMissingTitle')}>
          <Image /> {t('chat.attachMissing')}
        </span>
      }
    >
      <img src={src()} alt="" style={style} />
    </Show>
  )
}

function AttList(atts: Attachment[]) {
  return (
    <div style={{ display: 'flex', 'flex-wrap': 'wrap', gap: '6px', 'margin-bottom': '7px' }}>
      <For each={atts}>
        {(a) =>
          a.kind === 'image' ? (
            <AttImg att={a} />
          ) : (
            <span class="att-chip"><Paperclip /> {a.name}</span>
          )
        }
      </For>
    </div>
  )
}

const ACT_ICONS = { check: Check, warn: TriangleAlert, err: CircleX, stop: Square } as const

function actParams(row: ActRow): Record<string, string | number> {
  const out: Record<string, string | number> = {}
  for (const [k, v] of Object.entries(row.params ?? {})) {
    if (k === 'day' && typeof v === 'string') out[k] = relDay(v, todayIso(), getLocale())
    else if (k === 'what' && typeof v === 'string') out[k] = t(`kind.${v}`)
    else out[k] = v
  }
  return out
}

function ActLine(props: { row: ActRow }) {
  const Icon = (): typeof Check => ACT_ICONS[props.row.icon as keyof typeof ACT_ICONS] ?? Check
  const text = (): string =>
    props.row.code
      ? errText({ code: props.row.code, params: actParams(props.row) })
      : t(props.row.key, actParams(props.row))
  const parts = (): [string, string] => {
    const s = text()
    const i = s.indexOf(' · ')
    return i > 0 ? [s.slice(0, i), s.slice(i)] : [s, '']
  }
  const lv = (): string => props.row.level
  return (
    <div class={'act-row lv-' + lv()}>
      <Dynamic component={Icon()} />
      <span>
        <Show when={lv() === 'ok' || lv() === 'info'} fallback={text()}>
          <b class={'lv-' + lv()}>{parts()[0]}</b>
          {parts()[1]}
        </Show>
      </span>
    </div>
  )
}

function ActBlock(props: { act: ActRow[] | string }) {
  return (
    <Show
      when={Array.isArray(props.act) ? props.act : null}
      fallback={<div class="act" innerHTML={props.act as string} />}
    >
      {(rows) => (
        <div class="act act-v2">
          <For each={rows()}>{(r) => <ActLine row={r} />}</For>
        </div>
      )}
    </Show>
  )
}

export default function MessageList() {
  let box: HTMLDivElement | undefined

  createEffect(
    on([messages, streamText, streamReasoning, streamActs], () => {
      if (box) box.scrollTop = box.scrollHeight
    })
  )

  return (
    <div class="messages" ref={box}>
      <For each={messages()}>
        {(m: MessageRow) => (
          <div class={'msg ' + m.role}>
            <div class="who">
              {m.role === 'user' ? t('chat.you') : t('chat.ai')} · {fullStamp(m.ts)}
            </div>
            <div class="bubble">
              <Show when={m.atts ?? null}>{(atts) => AttList(atts())}</Show>
              <Show when={m.id === streamingMsgId()}>
                <ReasoningBlock text={streamReasoning()} />
              </Show>
              <Show when={m.id !== streamingMsgId() && (m.reasoning ?? null)}>
                {(r) => <ReasoningBlock text={r()} done />}
              </Show>
              {m.id === streamingMsgId() ? streamText() : m.text}
              <Show when={m.id === streamingMsgId()}>
                <Show when={streamText()} fallback={<Show when={!streamReasoning()}><span class="typing-dots">{t('chat.thinking')}</span></Show>}>
                  <span class="cursor">▌</span>
                </Show>
              </Show>
              <Show when={m.id === streamingMsgId()}>
                <Show when={streamActs().length > 0}>
                  <ActBlock act={streamActs()} />
                </Show>
              </Show>
              <Show when={m.id !== streamingMsgId() && m.act}>
                <ActBlock act={m.act as ActRow[] | string} />
              </Show>
              <Show when={m.id !== streamingMsgId() && m.web}>
                <div style={{ 'margin-top': '8px' }}>
                  <button
                    class="btn sm"
                    onClick={() => openTab({ kind: 'webresult', titleKey: 'tab.webresult', query: m.web!.query, titleParams: { query: m.web!.query }, msgId: m.id })}
                  >
                    <Globe /> {t('web.viewResult')}
                  </button>
                </div>
              </Show>
            </div>
          </div>
        )}
      </For>
    </div>
  )
}

function ReasoningBlock(props: { text: string; done?: boolean }) {
  const [open, setOpen] = createSignal(false)
  const text = (): string => props.text
  const tail = (): string => {
    const t = text()
    if (!t) return ''
    const lastLine = t.split('\n').filter((l) => l.trim()).pop() ?? ''
    const s = lastLine.trim()
    return s.length > 60 ? `…${s.slice(-60)}` : s
  }
  return (
    <Show when={text()}>
      <div class="reasoning" classList={{ open: open(), done: props.done ?? false }}>
        <button type="button" class="reasoning-head" onClick={() => setOpen((v) => !v)}>
          <Brain /> {props.done ? t('chat.thinkingDone') : t('chat.thinkingNow')}
          <Show when={!open()}>
            <span class="reasoning-tail">{tail()}</span>
          </Show>
        </button>
        <Show when={open()}>
          <div class="reasoning-body">{text()}</div>
        </Show>
      </div>
    </Show>
  )
}
