import { createSignal, onMount, onCleanup, createEffect, on } from 'solid-js'
import type { ScheduleRow } from '../preload/types'
import {
  api,
  unwrap,
  toast,
  refreshData,
  drawerScheduleId,
  closeScheduleDrawer,
  schedule,
  setScheduleDirty
} from '../store'
import { daucusConfirm } from '../daucus/store'
import { todayIso } from '../shared/datetime'
import { t, errText } from '../i18n'
import { X } from '../icon'

const SLIDE_MS = 220

export default function ScheduleDrawer() {
  const [title, setTitle] = createSignal('')
  const [date, setDate] = createSignal('')
  const [time, setTime] = createSignal('')
  const [detail, setDetail] = createSignal('')
  const [saving, setSaving] = createSignal(false)

  const [snapshot, setSnapshot] = createSignal({ title: '', day: '', time: '', detail: '' })

  const [shown, setShown] = createSignal(false)
  const [closing, setClosing] = createSignal(false)
  let asking = false

  let titleInput: HTMLInputElement | undefined

  const isNew = (): boolean => drawerScheduleId() === 'new'

  createEffect(
    on(
      drawerScheduleId,
      (id) => {
        if (id == null) return
        const row = id === 'new' ? undefined : schedule().find((s: ScheduleRow) => s.id === id)
        const nextTitle = row?.title ?? ''
        const nextDate = row?.day ?? (id === 'new' ? todayIso() : '')
        const nextTime = row?.time ?? ''
        const nextDetail = row?.detail ?? ''
        setTitle(nextTitle)
        setDate(nextDate)
        setTime(nextTime)
        setDetail(nextDetail)
        setSnapshot({ title: nextTitle, day: nextDate, time: nextTime, detail: nextDetail })
      },
      { defer: false }
    )
  )

  const dirty = (): boolean => {
    const s = snapshot()
    return title() !== s.title || date() !== s.day || time() !== s.time || detail() !== s.detail
  }

  createEffect(() => setScheduleDirty(dirty()))
  onCleanup(() => setScheduleDirty(false))

  function unmount(): void {
    if (closing()) return
    setClosing(true)
    setShown(false)
    setTimeout(() => closeScheduleDrawer(), SLIDE_MS)
  }

  function requestClose(): void {
    if (closing() || asking || saving()) return
    if (!dirty()) {
      unmount()
      return
    }
    asking = true
    void (async () => {
      try {
        const ok = await daucusConfirm({
          title: t('editor.discard.title'),
          message: t('editor.discard.msg'),
          okText: t('editor.discard.ok'),
          cancelText: t('daucus.cancel'),
          kind: 'warn'
        })
        if (ok) unmount()
      } finally {
        asking = false
      }
    })()
  }

  async function save(): Promise<void> {
    const id = drawerScheduleId()
    if (id == null || saving()) return
    if (!title().trim()) {
      toast(t('edit.field.titleRequired'), true)
      return
    }
    if (!date() || !time()) {
      toast(t('edit.field.dayTimeRequired'), true)
      return
    }
    setSaving(true)
    try {
      const payload = { day: date(), time: time(), title: title().trim(), detail: detail() }
      if (id === 'new') await unwrap(api().schCreate(payload))
      else await unwrap(api().schUpdate(id, payload))
      await refreshData()
      toast(t('edit.saved'))
      unmount()
    } catch (e) {
      toast(errText(e), true)
    } finally {
      setSaving(false)
    }
  }

  onMount(() => {
    requestAnimationFrame(() => setShown(true))
    titleInput?.focus()

    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        requestClose()
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void save()
      }
    }
    document.addEventListener('keydown', onKey)
    onCleanup(() => document.removeEventListener('keydown', onKey))
  })

  return (
    <div
      class={shown() ? 'drawer-mask open' : 'drawer-mask'}
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose()
      }}
    >
      <div class="drawer" role="dialog" aria-label={t(isNew() ? 'edit.title.new.schedule' : 'edit.title.schedule')}>
        <div class="drawer-h">
          <h2>{t(isNew() ? 'edit.title.new.schedule' : 'edit.title.schedule')}</h2>
          <div class="cl" title={t('tab.close')} onClick={requestClose}>
            <X />
          </div>
        </div>

        <div class="drawer-b">
          <div class="frow">
            <label>
              {t('edit.field.title')} <span class="req">*</span>
            </label>
            <input
              ref={titleInput}
              value={title()}
              placeholder={t('edit.field.titlePlaceholder')}
              onInput={(e) => setTitle(e.currentTarget.value)}
            />
          </div>

          <div class="frow">
            <label>
              {t('edit.field.day')} <span class="req">*</span>
            </label>
            <input type="date" value={date()} onInput={(e) => setDate(e.currentTarget.value)} />
          </div>

          <div class="frow">
            <label>
              {t('edit.field.time')} <span class="req">*</span>
            </label>
            <input type="time" value={time()} onInput={(e) => setTime(e.currentTarget.value)} />
          </div>

          <div class="frow">
            <label>{t('edit.field.detail')}</label>
            <textarea
              rows={10}
              value={detail()}
              placeholder={t('edit.field.detailPlaceholder')}
              onInput={(e) => setDetail(e.currentTarget.value)}
            />
          </div>
        </div>

        <div class="drawer-f">
          <button class="btn" disabled={saving()} onClick={requestClose}>
            {t('common.cancel')}
          </button>
          <button class="btn primary" disabled={saving()} onClick={() => void save()}>
            {saving() ? t('edit.saving') : t('common.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
