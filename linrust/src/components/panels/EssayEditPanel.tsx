import { createSignal, createEffect, on, onMount, onCleanup, Show } from 'solid-js'
import type { EssayRow } from '../../preload/types'
import {
  api,
  unwrap,
  toast,
  refreshData,
  essays,
  updateTab,
  system
} from '../../store'
import { useTiptap } from '../../editor/useTiptap'
import { buildExtensions } from '../../editor/extensions'
import Toolbar from '../../editor/Toolbar'
import { stripHardBreakSpaces } from '../../shared/mdtext'
import { t, errText } from '../../i18n'

export default function EssayEditPanel(props: {
  tabId: number
  itemId: number | null
  draft?: { title?: string; body?: string }
}) {
  const ro = (): boolean => system()?.readonly === true

  const initial = (): { title: string; body: string; updated: number } => {
    if (props.itemId == null) {
      return { title: props.draft?.title ?? '', body: props.draft?.body ?? '', updated: 0 }
    }
    const e = essays().find((r: EssayRow) => r.id === props.itemId)
    return { title: e?.title ?? '', body: e?.body ?? '', updated: e?.updated ?? 0 }
  }

  const init = initial()
  const [title, setTitle] = createSignal(init.title)
  const [saving, setSaving] = createSignal(false)
  const [openedAt, setOpenedAt] = createSignal(init.updated)
  const [stale, setStale] = createSignal(false)
  const [savedId, setSavedId] = createSignal<number | null>(props.itemId)

  let ready = false

  const { ref, ed, rev } = useTiptap({
    extensions: buildExtensions(),
    content: init.body,
    contentType: 'markdown',
    editable: !ro(),
    autofocus: 'start',
    editorProps: {
      attributes: { class: 'ProseMirror' },
      handleDOMEvents: {
        click: (_view, ev) => {
          const target = ev.target as HTMLElement
          const a = target.closest?.('a')
          if (!a) return false
          const href = a.getAttribute('href')
          if (href && (ev.ctrlKey || ev.metaKey)) {
            ev.preventDefault()
            void unwrap(api().webOpenExternal(href)).catch((e) => toast(errText(e), true))
            return true
          }
          return false
        }
      }
    },
    onUpdate: () => markDirty()
  })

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

  async function save(): Promise<void> {
    const editor = ed()
    if (!editor || saving() || ro()) return
    if (!title().trim()) {
      toast(t('edit.field.titleRequired'), true)
      return
    }
    setSaving(true)
    try {
      const body = stripHardBreakSpaces(editor.getMarkdown())
      const id = savedId()
      if (id == null) {
        const row = await unwrap(api().essayCreate({ title: title().trim(), body }))
        setSavedId(row.id)
        updateTab(props.tabId, {
          itemId: row.id,
          titleKey: 'tab.essayedit',
          titleParams: { title: title().trim() },
          dirty: false
        })
        setOpenedAt(row.updated)
      } else {
        const row = await unwrap(api().essayUpdate(id, { title: title().trim(), body }))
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
    const editor = ed()
    const id = savedId()
    if (!editor || id == null) return
    const e = essays().find((r: EssayRow) => r.id === id)
    if (!e) return
    setTitle(e.title)
    editor.commands.setContent(e.body, { contentType: 'markdown' })
    setOpenedAt(e.updated)
    setStale(false)
    updateTab(props.tabId, { dirty: false, titleParams: { title: e.title } })
  }

  createEffect(() => {
    ed()?.setEditable(!ro())
  })

  onMount(() => {
    updateTab(props.tabId, {
      titleKey: props.itemId == null ? 'tab.essayedit.new' : 'tab.essayedit',
      titleParams: { title: title().trim() || t('editor.titlePlaceholder') }
    })
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void save()
      }
    }
    document.addEventListener('keydown', onKey)
    onCleanup(() => document.removeEventListener('keydown', onKey))
    ready = true
  })

  createEffect(
    on(
      () => props.draft,
      (d) => {
        if (!d || props.itemId != null || !ready) return
        const editor = ed()
        setTitle(d.title ?? '')
        editor?.commands.setContent(d.body ?? '', { contentType: 'markdown' })
        updateTab(props.tabId, { titleParams: { title: d.title ?? '' } })
      }
    )
  )

  createEffect(() => {
    const id = savedId()
    if (id == null) return
    if (saving()) return
    const row = essays().find((r: EssayRow) => r.id === id)
    if (row == null) {
      setStale(true)
      return
    }
    setStale(row.updated !== openedAt())
  })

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
          <button class="btn primary" disabled={saving() || ro()} onClick={() => void save()}>
            {saving() ? t('edit.saving') : t('common.save')}
          </button>
        </div>
      </div>

      <Show when={stale()}>
        <div class="editor-stale">
          <span>{t('editor.stale.msg', { what: t('kind.essays') })}</span>
          <button class="btn sm" onClick={reload}>
            {t('editor.stale.reload')}
          </button>
          <button class="btn sm danger" onClick={() => setStale(false)}>
            {t('editor.stale.overwrite')}
          </button>
        </div>
      </Show>

      <Show when={!ro()}>
        <Toolbar ed={ed} rev={rev} />
      </Show>

      <div class="editor-body">
        <div class="md-body" ref={ref} />
      </div>
    </div>
  )
}
