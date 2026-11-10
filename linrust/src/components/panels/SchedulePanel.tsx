import { For, Show } from 'solid-js'
import type { ScheduleRow } from '../../preload/types'
import { schedule, api, unwrap, toast, refreshData, openScheduleDrawer, openScheduleDetail, toggleItemLock, system, scheduleView, setScheduleView } from '../../store'
import { relDay, isIsoDay, todayIso } from '../../shared/datetime'
import { Calendar, Check, RotateCcw, Pencil, Eye, Trash, Lock, LockOpen, Plus } from '../../icon'
import { t, errText, getLocale } from '../../i18n'
import ViewToggle from '../ViewToggle'

function groupOrder(day: string): string {
  if (!isIsoDay(day)) return 'zzzz-zz-zz'
  return day
}

export default function SchedulePanel() {
  const today = todayIso()
  const ro = (): boolean => system()?.readonly === true

  const groups = (): Array<[string, ScheduleRow[]]> => {
    const map = new Map<string, ScheduleRow[]>()
    for (const s of schedule()) {
      const arr = map.get(s.day) ?? []
      arr.push(s)
      map.set(s.day, arr)
    }
    return [...map.entries()].sort((a, b) => groupOrder(a[0]).localeCompare(b[0]))
  }

  const isOverdue = (day: string): boolean => isIsoDay(day) && day < today

  async function toggle(id: number): Promise<void> {
    try {
      await unwrap(api().schToggle(id))
      await refreshData()
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function remove(id: number, title: string): Promise<void> {
    try {
      await unwrap(api().schDelete(id))
      await refreshData()
      toast(t('item.deleted', { title }))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function onLock(id: number, locked: boolean): Promise<void> {
    try {
      await toggleItemLock('schedule', id, !locked)
    } catch (e) {
      toast(errText(e), true)
    }
  }

  return (
    <>
      <div class="panel-head" style={{ display: 'flex', 'align-items': 'flex-start', 'justify-content': 'space-between', gap: '12px' }}>
        <div>
          <h2><Calendar /> {t('kind.schedule')}</h2>
          <div class="desc">
            {t('panel.count', { n: schedule().length })}
            <ViewToggle mode={scheduleView} onChange={setScheduleView} />
          </div>
        </div>
        <button class="btn primary" disabled={ro()} onClick={() => openScheduleDrawer(null)}>
          <Plus /> {t('list.new')}
        </button>
      </div>
      <Show
        when={groups().length > 0}
        fallback={
          <div class="empty">
            <div class="ic"><Calendar /></div>{t('sch.empty')}
          </div>
        }
      >
        <For each={groups()}>
          {([day, items]) => (
            <div class={'day-group' + (isOverdue(day) ? ' overdue' : '')}>
              <div class="dh">{relDay(day, today, getLocale())}</div>
              <div class={scheduleView() === 'card' ? 'sch-grid' : 'sch-list'}>
                <For each={items.sort((a, b) => a.time.localeCompare(b.time))}>
                {(s) => (
                  <div class={'sch obj' + (s.done ? ' done' : '') + (s.locked ? ' locked' : '')}>
                    <div class="tl">
                      <div class="hh">{s.time}</div>
                      <div class="dd">{s.day}</div>
                    </div>
                    <div class="bd">
                      <div class="ti clickable" title={t('sch.view')} onClick={() => openScheduleDetail(s.id)}>
                        <Show when={s.locked}>
                          <span class="lockmark" title={t('sch.locked')}><Lock /></span>
                        </Show>
                        {s.title}
                      </div>
                      <Show when={s.detail}>
                        <div class="de">{s.detail}</div>
                      </Show>
                    </div>
                    <div class="oa">
                      <button title={t('sch.view')} onClick={() => openScheduleDetail(s.id)}>
                        <Eye />
                      </button>
                      <button
                        class={s.locked ? 'lockbtn on' : 'lockbtn'}
                        title={s.locked ? t('sch.unlockHint') : t('sch.lockOn')}
                        disabled={ro()}
                        onClick={() => void onLock(s.id, s.locked === true)}
                      >
                        <Show when={s.locked} fallback={<Lock />}>
                          <LockOpen />
                        </Show>
                      </button>
                      <button
                        title={s.locked ? t('sch.doneLocked') : s.done ? t('sch.undone') : t('sch.done')}
                        disabled={s.locked || ro()}
                        onClick={() => void toggle(s.id)}
                      >
                        <Show when={s.done} fallback={<Check />}>
                          <RotateCcw />
                        </Show>
                      </button>
                      <button
                        title={s.locked ? t('sch.editLocked') : t('sch.edit')}
                        disabled={s.locked || ro()}
                        onClick={() => openScheduleDrawer(s.id)}
                      >
                        <Pencil />
                      </button>
                      <button
                        class="del"
                        title={s.locked ? t('sch.deleteLocked') : t('sch.delete')}
                        disabled={s.locked || ro()}
                        onClick={() => void remove(s.id, s.title)}
                      >
                        <Trash />
                      </button>
                    </div>
                  </div>
                )}
                </For>
              </div>
            </div>
          )}
        </For>
      </Show>
    </>
  )
}
