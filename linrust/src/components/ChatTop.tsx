import { createSignal, For, Show, onMount, onCleanup } from 'solid-js'
import type { ConversationMeta } from '../preload/types'
import {
  conversations,
  currentConvId,
  setCurrentConvId,
  refreshMessages,
  refreshConversations,
  renameConversation,
  deleteConversation,
  toggleItemLock,
  api,
  unwrap,
  toast,
  system
} from '../store'
import { daucusConfirm, daucusCurrent, daucusForm } from '../daucus'
import { fullStamp } from '../shared/datetime'
import { t, errText } from '../i18n'
import { Plus, RotateCcwClock, Pencil, Trash, Lock, LockOpen } from '../icon'
import logoUrl from '../logo.svg'

function convTitle(c: ConversationMeta): string {
  return c.title || t('conv.untitled')
}

export default function ChatTop() {
  const [histOpen, setHistOpen] = createSignal(false)
  const [busyId, setBusyId] = createSignal<number | null>(null)
  let root: HTMLDivElement | undefined

  onMount(() => {
    const onDocClick = (e: MouseEvent): void => {
      if (daucusCurrent() != null) return
      if (histOpen() && root && !root.contains(e.target as Node)) setHistOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (daucusCurrent() != null) return
      if (e.key === 'Escape') setHistOpen(false)
    }
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onKey)
    onCleanup(() => {
      document.removeEventListener('click', onDocClick)
      document.removeEventListener('keydown', onKey)
    })
  })

  async function newChat(): Promise<void> {
    try {
      await unwrap(api().convCreate())
      await Promise.all([refreshConversations(), refreshMessages()])
      setHistOpen(false)
      toast(t('chat.newStarted'))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function switchConv(id: number): Promise<void> {
    try {
      await unwrap(api().convSwitch(id))
    } catch (e) {
      toast(errText(e), true)
      return
    }
    setCurrentConvId(id)
    await refreshMessages()
    setHistOpen(false)
  }

  async function renameConv(c: ConversationMeta): Promise<void> {
    const r = await daucusForm({
      title: t('chat.renameTitle'),
      fields: [
        {
          name: 'title',
          label: t('chat.renameLabel'),
          value: convTitle(c),
          placeholder: t('chat.renamePlaceholder'),
          required: true,
          hint: t('chat.renameHint')
        }
      ],
      okText: t('common.save')
    })
    if (!r) return
    const title = (r.title ?? '').trim()
    if (!title || title === c.title) return
    setBusyId(c.id)
    try {
      await renameConversation(c.id, title)
      toast(t('chat.renamed'))
    } catch (e) {
      toast(errText(e), true)
    } finally {
      setBusyId(null)
    }
  }

  async function removeConv(c: ConversationMeta): Promise<void> {
    const yes = await daucusConfirm({
      title: t('chat.deleteTitle'),
      message: t('chat.deleteMsg', { title: convTitle(c), count: c.msgCount }),
      okText: t('chat.deleteOk'),
      kind: 'danger'
    })
    if (!yes) return
    setBusyId(c.id)
    try {
      await deleteConversation(c.id)
      toast(t('chat.deleted'))
    } catch (e) {
      toast(errText(e), true)
    } finally {
      setBusyId(null)
    }
  }

  async function lockConv(c: ConversationMeta): Promise<void> {
    setBusyId(c.id)
    try {
      await toggleItemLock('conversation', c.id, c.locked !== true)
    } catch (e) {
      toast(errText(e), true)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div class="chat-top" ref={root}>
      <img class="logo" src={logoUrl} alt="Knote" draggable={false} />
      <span>Knote</span>
      <span class="spacer" />
      <button class="ibtn" title={t('chat.newConv')} onClick={newChat}>
        <Plus />
      </button>
      <button
        class="ibtn"
        title={t('chat.convList')}
        onClick={() => setHistOpen((v) => !v)}
      >
        <RotateCcwClock />
      </button>

      <Show when={histOpen()}>
        <div class="pop wide open">
          <div class="pop-head">{t('chat.convList')}</div>
          <Show
            when={conversations().length > 0}
            fallback={<div class="hist-empty">{t('chat.histEmpty')}</div>}
          >
            <For each={conversations()}>
              {(c) => (
                <div
                  class={'hist obj' + (c.id === currentConvId() ? ' active' : '') + (c.locked ? ' locked' : '')}
                  onClick={() => void switchConv(c.id)}
                >
                  <div class="t">
                    <Show when={c.locked}>
                      <span class="lockmark" title={t('chat.lockMark')}><Lock /></span>
                    </Show>
                    {convTitle(c)}
                  </div>
                  <div class="m">
                    {t('chat.msgCount', { n: c.msgCount })} · {fullStamp(c.updatedAt)}
                  </div>
                  <div class="oa">
                    <button
                      class={c.locked ? 'lockbtn on' : 'lockbtn'}
                      title={c.locked ? t('chat.lockedTip') : t('chat.lockTip')}
                      disabled={busyId() === c.id || system()?.readonly === true}
                      onClick={(e) => {
                        e.stopPropagation()
                        void lockConv(c)
                      }}
                    >
                      <Show when={c.locked} fallback={<Lock />}>
                        <LockOpen />
                      </Show>
                    </button>
                    <button
                      title={t('chat.rename')}
                      disabled={busyId() === c.id}
                      onClick={(e) => {
                        e.stopPropagation()
                        void renameConv(c)
                      }}
                    >
                      <Pencil />
                    </button>
                    <Show when={!c.locked}>
                      <button
                        class="del"
                        title={t('chat.deleteTip')}
                        disabled={busyId() === c.id || system()?.readonly === true}
                        onClick={(e) => {
                          e.stopPropagation()
                          void removeConv(c)
                        }}
                      >
                        <Trash />
                      </button>
                    </Show>
                  </div>
                </div>
              )}
            </For>
          </Show>
        </div>
      </Show>
    </div>
  )
}
