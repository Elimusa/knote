import { For, Show, onMount } from 'solid-js'
import type { TrashItem, TrashKind } from '../../preload/types'
import { trash, api, unwrap, toast, refreshData, refreshTrash, refreshConversations, system } from '../../store'
import { daucusConfirm } from '../../daucus'
import { fullStamp } from '../../shared/datetime'
import { Trash as TrashIcon, RotateCcw, Calendar, NotebookPen, PenLine, RotateCcwClock } from '../../icon'
import { t, errText } from '../../i18n'

function KindIcon(props: { kind: TrashKind }) {
  return (
    <Show when={props.kind === 'notes'} fallback={
      <Show when={props.kind === 'essays'} fallback={
        <Show when={props.kind === 'schedule'} fallback={<RotateCcwClock />}>
          <Calendar />
        </Show>
      }>
        <PenLine />
      </Show>
    }>
      <NotebookPen />
    </Show>
  )
}

export default function TrashPanel() {
  const ro = (): boolean => system()?.readonly === true

  onMount(() => {
    void refreshTrash().catch((e) => toast(errText(e), true))
  })

  async function restore(it: TrashItem): Promise<void> {
    try {
      await unwrap(api().trashRestore(it.kind, it.id))
      await refreshData()
      if (it.kind === 'conversations') await refreshConversations()
      toast(t('trash.restoreOk', { title: it.title ?? t(`kind.${it.kind}`) }))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function purge(it: TrashItem): Promise<void> {
    const ok = await daucusConfirm({
      title: t('trash.purgeTitle'),
      message: t('trash.purgeMsg', { title: it.title ?? t(`kind.${it.kind}`) }),
      okText: t('trash.purgeOk'),
      kind: 'danger'
    })
    if (!ok) return
    try {
      await unwrap(api().trashPurge(it.kind, it.id))
      await refreshTrash()
      toast(t('trash.purgeDone'))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function clearAll(): Promise<void> {
    const n = trash().length
    if (n === 0) return
    const ok = await daucusConfirm({
      title: t('trash.clearAllTitle'),
      message: t('trash.clearAllMsg', { n }),
      okText: t('trash.clearAllOk'),
      kind: 'danger'
    })
    if (!ok) return
    try {
      const r = await unwrap(api().trashClear())
      await refreshTrash()
      toast(t('trash.clearAllDone', { n: r.removed }))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  return (
    <>
      <div class="panel-head">
        <h2><TrashIcon /> {t('trash.title')}</h2>
        <div class="desc">{t('panel.count', { n: trash().length })}</div>
      </div>
      <div class="trash-bar">
        <span class="hint">{t('trash.hint')}</span>
        <button
          class="btn danger-fill"
          disabled={ro() || trash().length === 0}
          title={ro() ? t('trash.clearAllRo') : t('trash.clearAll')}
          onClick={() => void clearAll()}
        >
          {t('trash.clearAll')}
        </button>
      </div>
      <Show
        when={trash().length > 0}
        fallback={
          <div class="empty">
            <div class="ic"><TrashIcon /></div>{t('trash.empty')}
          </div>
        }
      >
        <div class="trash-list">
          <For each={trash()}>
            {(it) => (
              <div class="trash-item obj">
                <span class="ki"><KindIcon kind={it.kind} /></span>
                <div class="bd">
                  <div class="ti">{it.title ?? t('trash.unreadable')}</div>
                  <div class="m">{t(`kind.${it.kind}`)} · {fullStamp(it.deletedAt)}</div>
                </div>
                <div class="oa">
                  <button
                    class="tr-act"
                    title={ro() ? t('trash.restoreRo') : t('trash.restore')}
                    disabled={ro()}
                    onClick={() => void restore(it)}
                  >
                    <RotateCcw /> {t('trash.restore')}
                  </button>
                  <button
                    class="tr-act del"
                    title={ro() ? t('trash.purgeRo') : t('trash.purge')}
                    disabled={ro()}
                    onClick={() => void purge(it)}
                  >
                    {t('trash.purge')}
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
