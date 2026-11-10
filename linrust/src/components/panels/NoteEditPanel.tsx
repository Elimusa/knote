import { createSignal, createEffect, on, onMount, onCleanup, Show } from 'solid-js'
import type { NoteRow } from '../../preload/types'
import {
  api,
  unwrap,
  toast,
  refreshData,
  notes,
  updateTab,
  system
} from '../../store'
import { useTiptap } from '../../editor/useTiptap'
import { buildExtensions } from '../../editor/extensions'
import { t, errText } from '../../i18n'

const PREVIEW_DEBOUNCE_MS = 250

export default function NoteEditPanel(props: {
  tabId: number
  itemId: number | null
  draft?: { title?: string; body?: string }
}) {
  const ro = (): boolean => system()?.readonly === true

  const initial = (): { title: string; body: string; updated: number } => {
    if (props.itemId == null) {
      return { title: props.draft?.title ?? '', body: props.draft?.body ?? '', updated: 0 }
    }
    const n = notes().find((r: NoteRow) => r.id === props.itemId)
    return { title: n?.title ?? '', body: n?.content ?? '', updated: n?.updated ?? 0 }
  }

  const init = initial()
  const [title, setTitle] = createSignal(init.title)
  const [src, setSrc] = createSignal(init.body)
  const [saving, setSaving] = createSignal(false)
  const [openedAt, setOpenedAt] = createSignal(init.updated)
  const [stale, setStale] = createSignal(false)
  const [pane, setPane] = createSignal<'src' | 'prev'>('src')
  const [savedId, setSavedId] = createSignal<number | null>(props.itemId)

  let previewHost: HTMLDivElement | undefined
  let timer: ReturnType<typeof setTimeout> | null = null
  let ready = false

  const preview = useTiptap({
    extensions: buildExtensions(),
    content: '',
    contentType: 'markdown',
    editable: false
  })

  function renderPreview(md: string): void {
    const ed = preview.ed()
    if (!ed) return
    const scroller = previewHost?.parentElement
    const y = scroller?.scrollTop ?? 0
    ed.commands.setContent(md, { contentType: 'markdown', emitUpdate: false })
    if (scroller) scroller.scrollTop = y
  }

  function schedulePreview(md: string): void {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      renderPreview(md)
    }, PREVIEW_DEBOUNCE_MS)
  }

  function markDirty(): void {
    if (!ready) return
    updateTab(props.tabId, { dirty: true })
  }

  function onTitle(e: Event): void {
    const v = (e.currentTarget as HTMLInputElement).value
    setTitle(v)
    markDirty()
    updateTab(props.tabId, { titleParams: { title: v.trim() || t('editor.titlePlaceholder') } })
  }

  function onSrc(e: Event): void {
    const v = (e.currentTarget as HTMLTextAreaElement).value
    setSrc(v)
    markDirty()
    schedulePreview(v)
  }

  async function save(): Promise<void> {
    if (saving() || ro()) return
    if (!title().trim()) {
      toast(t('edit.field.titleRequired'), true)
      return
    }
    setSaving(true)
    try {
      const id = savedId()
      const payload = { title: title().trim(), content: src() }
      if (id == null) {
        const row = await unwrap(api().noteCreate(payload))
        setSavedId(row.id)
        updateTab(props.tabId, {
          itemId: row.id,
          titleKey: 'tab.noteedit',
          titleParams: { title: title().trim() },
          dirty: false
        })
        setOpenedAt(row.updated)
      } else {
        const row = await unwrap(api().noteUpdate(id, payload))
        updateTab(props.tabId, { dirty: false })
        setOpenedAt(row.updated)
      }
      await refreshData()
      toast(t('edit.saved'))
    } catch (e) {
      toast(errText(e), true)
    } finally {
      setSaving(false)
    }
  }

  function reload(): void {
    const id = savedId()
    if (id == null) return
    const n = notes().find((r: NoteRow) => r.id === id)
    if (!n) return
    setTitle(n.title)
    setSrc(n.content)
    renderPreview(n.content)
    setOpenedAt(n.updated)
    setStale(false)
    updateTab(props.tabId, { dirty: false, titleParams: { title: n.title } })
  }

  onMount(() => {
    updateTab(props.tabId, {
      titleKey: props.itemId == null ? 'tab.noteedit.new' : 'tab.noteedit',
      titleParams: { title: title().trim() || t('editor.titlePlaceholder') }
    })
    renderPreview(src())
    ready = true
  })

  createEffect(
    on(
      () => props.draft,
      (d) => {
        if (!d || props.itemId != null || !ready) return
        setTitle(d.title ?? '')
        setSrc(d.body ?? '')
        renderPreview(d.body ?? '')
        updateTab(props.tabId, { titleParams: { title: d.title ?? '' } })
      }
    )
  )

  createEffect(() => {
    const id = savedId()
    if (id == null) return
    if (saving()) return
    const row = notes().find((r: NoteRow) => r.id === id)
    if (row == null) {
      setStale(true)
      return
    }
    setStale(row.updated !== openedAt())
  })

  onCleanup(() => {
    if (timer) clearTimeout(timer)
  })

  function onKeyDown(e: KeyboardEvent): void {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void save()
      return
    }
    if (e.key === 'Tab' && !ro()) {
      e.preventDefault()
      const ta = e.currentTarget as HTMLTextAreaElement
      const s = ta.selectionStart
      const en = ta.selectionEnd
      const next = src().slice(0, s) + '  ' + src().slice(en)
      setSrc(next)
      markDirty()
      schedulePreview(next)
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = s + 2
      })
    }
  }

  return (
    <div class="editor">
      <div class="editor-head">
        <input
          class="editor-title"
          value={title()}
          placeholder={t('editor.titlePlaceholder')}
          readonly={ro()}
          onInput={onTitle}
        />
        <div class="editor-acts">
          <button class="btn sm narrow-only" onClick={() => setPane(pane() === 'src' ? 'prev' : 'src')}>
            {pane() === 'src' ? t('editor.preview') : t('editor.source')}
          </button>
          <button class="btn primary" disabled={saving() || ro()} onClick={() => void save()}>
            {saving() ? t('edit.saving') : t('common.save')}
          </button>
        </div>
      </div>

      <Show when={stale()}>
        <div class="editor-stale">
          <span>{t('editor.stale.msg', { what: t('kind.notes') })}</span>
          <button class="btn sm" onClick={reload}>
            {t('editor.stale.reload')}
          </button>
          <button class="btn sm danger" onClick={() => setStale(false)}>
            {t('editor.stale.overwrite')}
          </button>
        </div>
      </Show>

      <div class="editor-split">
        <div class={'editor-src' + (pane() === 'prev' ? ' hide-narrow' : '')}>
          <textarea
            value={src()}
            placeholder={t('editor.mdHint')}
            spellcheck={false}
            readonly={ro()}
            onInput={onSrc}
            onKeyDown={onKeyDown}
          />
        </div>
        <div class={'editor-preview' + (pane() === 'src' ? ' hide-narrow' : '')}>
          <div
            class="md-body"
            ref={(el) => {
              previewHost = el
              preview.ref(el)
            }}
          />
        </div>
      </div>
    </div>
  )
}
