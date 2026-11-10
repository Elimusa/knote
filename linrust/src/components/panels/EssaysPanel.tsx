import { For, Show } from 'solid-js'
import { essays, api, unwrap, toast, refreshData, openEssayEditor, openEssayReader, toggleItemLock, system, essaysView, setEssaysView } from '../../store'
import { fullStamp } from '../../shared/datetime'
import { mdToText } from '../../shared/mdtext'
import { PenLine, Pencil, Eye, Trash, Lock, LockOpen, Plus } from '../../icon'
import { t, errText } from '../../i18n'
import ViewToggle from '../ViewToggle'

export default function EssaysPanel() {
  const ro = (): boolean => system()?.readonly === true

  async function remove(id: number, title: string): Promise<void> {
    try {
      await unwrap(api().essayDelete(id))
      await refreshData()
      toast(t('item.deleted', { title }))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function onLock(id: number, locked: boolean): Promise<void> {
    try {
      await toggleItemLock('essays', id, !locked)
    } catch (e) {
      toast(errText(e), true)
    }
  }

  return (
    <>
      <div class="panel-head" style={{ display: 'flex', 'align-items': 'flex-start', 'justify-content': 'space-between', gap: '12px' }}>
        <div>
          <h2><PenLine /> {t('kind.essays')}</h2>
          <div class="desc">
            {t('essays.count', { n: essays().length })}
            <ViewToggle mode={essaysView} onChange={setEssaysView} />
          </div>
        </div>
        <button class="btn primary" disabled={ro()} onClick={() => openEssayEditor(null)}>
          <Plus /> {t('list.new')}
        </button>
      </div>
      <Show
        when={essays().length > 0}
        fallback={
          <div class="empty">
            <div class="ic"><PenLine /></div>{t('essays.empty')}
          </div>
        }
      >
        <div class={essaysView() === 'card' ? 'essay-grid' : 'essay-list'}>
        <For each={essays()}>
          {(e) => (
            <div class={'essay obj' + (e.locked ? ' locked' : '')}>
              <div
                class="ti clickable"
                title={t('read.open')}
                onClick={() => openEssayReader(e.id)}
              >
                <Show when={e.locked}>
                  <span class="lockmark" title={t('sch.locked')}><Lock /></span>
                </Show>
                {e.title}
              </div>
              <div class="bo">{mdToText(e.body, 300)}</div>
              <div class="ft">{fullStamp(e.updated)}</div>
              <div class="oa">
                <button
                  title={t('read.open')}
                  onClick={() => openEssayReader(e.id)}
                >
                  <Eye />
                </button>
                <button
                  class={e.locked ? 'lockbtn on' : 'lockbtn'}
                  title={e.locked ? t('sch.unlockHint') : t('sch.lockOn')}
                  disabled={ro()}
                  onClick={() => void onLock(e.id, e.locked === true)}
                >
                  <Show when={e.locked} fallback={<Lock />}>
                    <LockOpen />
                  </Show>
                </button>
                <button
                  title={e.locked ? t('sch.editLocked') : t('sch.edit')}
                  disabled={e.locked || ro()}
                  onClick={() => openEssayEditor(e.id)}
                >
                  <Pencil />
                </button>
                <button
                  class="del"
                  title={e.locked ? t('sch.deleteLocked') : t('sch.delete')}
                  disabled={e.locked || ro()}
                  onClick={() => void remove(e.id, e.title)}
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
