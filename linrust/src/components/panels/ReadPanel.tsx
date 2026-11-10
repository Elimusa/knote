import { createEffect, Show } from 'solid-js'
import type { EssayRow, NoteRow } from '../../preload/types'
import { essays, notes } from '../../store'
import { useTiptap } from '../../editor/useTiptap'
import { buildExtensions } from '../../editor/extensions'
import { fullStamp } from '../../shared/datetime'
import { NotebookPen, PenLine, Lock } from '../../icon'
import { t } from '../../i18n'

export interface ReadPanelProps {
  kind: 'notes' | 'essays'
  itemId: number
}

export default function ReadPanel(props: ReadPanelProps) {
  const isNote = (): boolean => props.kind === 'notes'

  const row = (): { title: string; body: string; updated: number; locked: boolean } | null => {
    if (isNote()) {
      const n = notes().find((r: NoteRow) => r.id === props.itemId)
      return n ? { title: n.title, body: n.content, updated: n.updated, locked: n.locked === true } : null
    }
    const e = essays().find((r: EssayRow) => r.id === props.itemId)
    return e ? { title: e.title, body: e.body, updated: e.updated, locked: e.locked === true } : null
  }

  const preview = useTiptap({
    extensions: buildExtensions(),
    content: '',
    contentType: 'markdown',
    editable: false
  })

  createEffect(() => {
    const ed = preview.ed()
    const r = row()
    if (!ed) return
    ed.commands.setContent(r?.body ?? '', { contentType: 'markdown', emitUpdate: false })
  })

  return (
    <div class="editor">
      <div class="editor-head">
        <div class="read-title">
          <span class="rt-ic">
            <Show when={isNote()} fallback={<PenLine />}>
              <NotebookPen />
            </Show>
          </span>
          <span class="rt-tx">
            <Show when={row()?.locked}>
              <span class="lockmark" title={t('sch.locked')}><Lock /></span>
            </Show>
            {row()?.title || t('editor.titlePlaceholder')}
          </span>
        </div>
        <div class="read-meta">
          <Show when={row()}>{(r) => <span>{fullStamp(r().updated)}</span>}</Show>
        </div>
      </div>

      <div class="editor-body read-body">
        <div class="md-body" ref={preview.ref} />
        <Show when={!row()}>
          <div class="empty">
            <div class="ic">
              <Show when={isNote()} fallback={<PenLine />}>
                <NotebookPen />
              </Show>
            </div>
            {t('read.missing')}
          </div>
        </Show>
      </div>
    </div>
  )
}
