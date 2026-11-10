import { For, Show } from 'solid-js'
import { notes, api, unwrap, toast, refreshData, openNoteEditor, openNoteReader, toggleItemLock, system, notesView, setNotesView } from '../../store'
import { fullStamp } from '../../shared/datetime'
import { mdToText } from '../../shared/mdtext'
import { NotebookPen, Pencil, Eye, Trash, Lock, LockOpen, Plus } from '../../icon'
import { t, errText } from '../../i18n'
import ViewToggle from '../ViewToggle'

export default function NotesPanel() {
  const ro = (): boolean => system()?.readonly === true

  async function remove(id: number, title: string): Promise<void> {
    try {
      await unwrap(api().noteDelete(id))
      await refreshData()
      toast(t('item.deleted', { title }))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function onLock(id: number, locked: boolean): Promise<void> {
    try {
      await toggleItemLock('notes', id, !locked)
    } catch (e) {
      toast(errText(e), true)
    }
  }

  return (
    <>
      <div class="panel-head" style={{ display: 'flex', 'align-items': 'flex-start', 'justify-content': 'space-between', gap: '12px' }}>
        <div>
          <h2><NotebookPen /> {t('kind.notes')}</h2>
          <div class="desc">
            {t('panel.count', { n: notes().length })}
            <ViewToggle mode={notesView} onChange={setNotesView} />
          </div>
        </div>
        <button class="btn primary" disabled={ro()} onClick={() => openNoteEditor(null)}>
          <Plus /> {t('list.new')}
        </button>
      </div>
      <Show
        when={notes().length > 0}
        fallback={
          <div class="empty">
            <div class="ic"><NotebookPen /></div>{t('notes.empty')}
          </div>
        }
      >
        <div class={notesView() === 'card' ? 'note-grid' : 'note-list'}>
          <For each={notes()}>
            {(n) => (
              <div class={'note obj' + (n.locked ? ' locked' : '')}>
                <div
                  class="ti clickable"
                  title={t('read.open')}
                  onClick={() => openNoteReader(n.id)}
                >
                  <Show when={n.locked}>
                    <span class="lockmark" title={t('sch.locked')}><Lock /></span>
                  </Show>
                  {n.title}
                </div>
                <div class="co">{mdToText(n.content)}</div>
                <div class="ft">{fullStamp(n.updated)}</div>
                <div class="oa">
                  <button
                    title={t('read.open')}
                    onClick={() => openNoteReader(n.id)}
                  >
                    <Eye />
                  </button>
                  <button
                    class={n.locked ? 'lockbtn on' : 'lockbtn'}
                    title={n.locked ? t('sch.unlockHint') : t('sch.lockOn')}
                    disabled={ro()}
                    onClick={() => void onLock(n.id, n.locked === true)}
                  >
                    <Show when={n.locked} fallback={<Lock />}>
                      <LockOpen />
                    </Show>
                  </button>
                  <button
                    title={n.locked ? t('sch.editLocked') : t('sch.edit')}
                    disabled={n.locked || ro()}
                    onClick={() => openNoteEditor(n.id)}
                  >
                    <Pencil />
                  </button>
                  <button
                    class="del"
                    title={n.locked ? t('sch.deleteLocked') : t('sch.delete')}
                    disabled={n.locked || ro()}
                    onClick={() => void remove(n.id, n.title)}
                  >
                    <Trash />
                  </button>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
    </>
  )
}
