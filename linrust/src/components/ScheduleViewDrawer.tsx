import { createSignal, onMount, onCleanup, Show } from 'solid-js'
import type { ScheduleRow } from '../preload/types'
import {
  api,
  unwrap,
  toast,
  refreshData,
  schedule,
  detailScheduleId,
  closeScheduleDetail,
  system
} from '../store'
import { parseIsoDay, fullDayLabel } from '../shared/datetime'
import { t, errText, getLocale } from '../i18n'
import { X, Check, RotateCcw, Lock } from '../icon'

const SLIDE_MS = 220

export default function ScheduleViewDrawer() {
  const ro = (): boolean => system()?.readonly === true

  const row = (): ScheduleRow | null => {
    const id = detailScheduleId()
    if (id == null) return null
    return schedule().find((s: ScheduleRow) => s.id === id) ?? null
  }

  const dayLabel = (): string => {
    const r = row()
    if (!r) return ''
    const dt = parseIsoDay(r.day)
    return dt ? fullDayLabel(dt, getLocale()) : r.day
  }

  const canWrite = (): boolean => !ro() && row()?.locked !== true

  const [shown, setShown] = createSignal(false)
  const [closing, setClosing] = createSignal(false)
  const [toggling, setToggling] = createSignal(false)

  function requestClose(): void {
    if (closing() || toggling()) return
    setClosing(true)
    setShown(false)
    setTimeout(() => closeScheduleDetail(), SLIDE_MS)
  }

  async function toggleDone(): Promise<void> {
    const r = row()
    if (!r || toggling() || !canWrite()) return
    setToggling(true)
    try {
      await unwrap(api().schToggle(r.id))
      await refreshData()
    } catch (e) {
      toast(errText(e), true)
    } finally {
      setToggling(false)
    }
  }

  onMount(() => {
    requestAnimationFrame(() => setShown(true))

    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') requestClose()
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
      <div class="drawer" role="dialog" aria-label={t('sch.viewTitle')}>
        <div class="drawer-h">
          <h2>{t('sch.viewTitle')}</h2>
          <div class="cl" title={t('tab.close')} onClick={requestClose}>
            <X />
          </div>
        </div>

        <div class="drawer-b">
          <Show
            when={row()}
            fallback={<div class="sdv-missing">{t('sch.viewMissing')}</div>}
          >
            {(r) => (
              <>
                <div class="sdv-title">
                  <Show when={r().locked}>
                    <span class="lockmark" title={t('sch.locked')}>
                      <Lock />
                    </span>
                  </Show>
                  {r().title}
                </div>

                <span class={'sdv-badge' + (r().done ? ' done' : '')}>
                  {r().done ? t('sch.stateDone') : t('sch.statePending')}
                </span>

                <div class="sdv-rows">
                  <div class="sdv-row">
                    <span class="k">{t('edit.field.day')}</span>
                    <span class="v">{dayLabel()}</span>
                  </div>
                  <div class="sdv-row">
                    <span class="k">{t('edit.field.time')}</span>
                    <span class="v mono">{r().time}</span>
                  </div>
                </div>

                <div class="sdv-detail">
                  <div class="k">{t('edit.field.detail')}</div>
                  <Show
                    when={r().detail}
                    fallback={<div class="v nodetail">{t('sch.viewNoDetail')}</div>}
                  >
                    <div class="v">{r().detail}</div>
                  </Show>
                </div>
              </>
            )}
          </Show>
        </div>

        <div class="drawer-f">
          <button class="btn" onClick={requestClose}>
            {t('tab.close')}
          </button>
          <Show when={row()}>
            <button
              class="btn primary"
              title={row()?.locked ? t('sch.doneLocked') : ''}
              disabled={!canWrite() || toggling()}
              onClick={() => void toggleDone()}
            >
              <Show when={row()?.done} fallback={<Check />}>
                <RotateCcw />
              </Show>
              {row()?.done ? t('sch.undone') : t('sch.done')}
            </button>
          </Show>
        </div>
      </div>
    </div>
  )
}
