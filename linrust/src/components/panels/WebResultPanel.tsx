import { createSignal, For, Show, createMemo } from 'solid-js'
import { messages, api, unwrap, toast, openNoteEditor, openEssayEditor } from '../../store'
import { t, errText } from '../../i18n'
import { fullStamp } from '../../shared/datetime'
import { Globe, ExternalLink } from '../../icon'

export default function WebResultPanel(props: { query: string; msgId?: number }) {
  const msg = createMemo(() => (props.msgId == null ? undefined : messages().find((m) => m.id === props.msgId)))
  const web = createMemo(() => msg()?.web ?? null)
  const digest = createMemo(() => msg()?.text ?? '')

  const [expanded, setExpanded] = createSignal<Set<number>>(new Set())
  function toggle(i: number): void {
    const s = new Set(expanded())
    if (s.has(i)) s.delete(i)
    else s.add(i)
    setExpanded(s)
  }

  async function open(url: string): Promise<void> {
    try {
      await unwrap(api().webOpenExternal(url))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  function saveAs(kind: 'notes' | 'essays'): void {
    const w = web()
    if (!w) return
    const title = t('web.noteTitleDefault', { query: w.query })
    const srcLines = w.sources.map((s, i) => `[${i + 1}] ${s.title}\n${s.url}`).join('\n\n')
    const body = `${digest()}\n\n---\n${t('web.sources', { n: w.sources.length })}\n\n${srcLines}`
    if (kind === 'notes') openNoteEditor(null, { title, body })
    else openEssayEditor(null, { title, body })
  }

  const digestParts = createMemo<Array<{ type: 'text'; v: string } | { type: 'ref'; n: number }>>(() => {
    const src = web()?.sources ?? []
    const text = digest()
    const parts: Array<{ type: 'text'; v: string } | { type: 'ref'; n: number }> = []
    const re = /\[(\d{1,2})\]/g
    let last = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(text)) !== null) {
      const n = Number(m[1])
      if (n >= 1 && n <= src.length) {
        if (m.index > last) parts.push({ type: 'text', v: text.slice(last, m.index) })
        parts.push({ type: 'ref', n })
        last = m.index + m[0].length
      }
    }
    if (last < text.length) parts.push({ type: 'text', v: text.slice(last) })
    return parts
  })

  return (
    <div class="page wide">
      <Show
        when={web()}
        fallback={
          <div class="empty">
            <div class="ic">
              <Globe />
            </div>
            {t('web.empty')}
          </div>
        }
      >
        {(w) => (
          <>
            <div class="panel-head">
              <h2>
                <Globe /> {t('tab.webresult', { query: w().query })}
              </h2>
              <div class="desc">{t('web.meta', { query: w().query, provider: w().provider, at: fullStamp(w().at) })}</div>
            </div>

            <Show when={digest()}>
              <div class="fsec">{t('web.digest')}</div>
              <div style={{ 'white-space': 'pre-wrap', 'line-height': '1.7', 'margin-bottom': '8px' }}>
                <For each={digestParts()}>
                  {(p) =>
                    p.type === 'text' ? (
                      <span>{p.v}</span>
                    ) : (
                      <sup
                        class="web-ref"
                        title={t('web.open')}
                        style={{ color: 'var(--accent)', cursor: 'pointer', 'font-weight': '600' }}
                        onClick={() => {
                          const s = w().sources[p.n - 1]
                          if (s) void open(s.url)
                        }}
                      >
                        [{p.n}]
                      </sup>
                    )
                  }
                </For>
              </div>
            </Show>

            <div class="fsec">{t('web.sources', { n: w().sources.length })}</div>
            <For each={w().sources}>
              {(s, i) => (
                <div class="hit" style={{ 'align-items': 'flex-start' }}>
                  <span class="kind">{i() + 1}</span>
                  <div class="bd">
                    <div class="ti">{s.title}</div>
                    <div class="sn" style={{ color: 'var(--text-dim)', 'font-size': '12px' }}>
                      {s.site}
                      <Show when={s.date}> · {s.date}</Show>
                    </div>
                    <Show when={s.snippet || s.content}>
                      <div style={{ 'margin-top': '6px', display: 'flex', gap: '10px', 'align-items': 'center' }}>
                        <button class="btn sm" onClick={() => toggle(i())}>
                          {expanded().has(i()) ? t('web.collapseSnippet') : t('web.expandSnippet')}
                        </button>
                      </div>
                      <Show when={expanded().has(i())}>
                        <div class="sn" style={{ 'margin-top': '6px', 'white-space': 'pre-wrap' }}>{s.content || s.snippet}</div>
                      </Show>
                    </Show>
                    <div style={{ 'margin-top': '6px' }}>
                      <button class="btn sm" onClick={() => void open(s.url)}>
                        <ExternalLink /> {t('web.open')}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </For>

            <div style={{ 'margin-top': '16px', display: 'flex', gap: '8px' }}>
              <button class="btn" onClick={() => saveAs('notes')}>
                {t('web.saveNote')}
              </button>
              <button class="btn" onClick={() => saveAs('essays')}>
                {t('web.saveEssay')}
              </button>
            </div>
          </>
        )}
      </Show>
    </div>
  )
}
