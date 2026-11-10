import { createMemo, createSignal, For, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import type { ConversationMeta, ScheduleRow, TabKind } from '../../preload/types'
import {
  api,
  unwrap,
  toast,
  refreshData,
  refreshMessages,
  setCurrentConvId,
  conversations,
  currentConvId,
  schedule,
  notes,
  essays,
  profile,
  openTab,
  openScheduleDrawer,
  openScheduleDetail,
  sendAndOpen,
  toggleItemLock,
  system
} from '../../store'
import { relDay, isIsoDay, todayIso, isoDay, parseIsoDay, fullStamp, fullDayLabel, monthLabel as fmtMonthLabel, monthDay } from '../../shared/datetime'
import { getLocale, t, errText } from '../../i18n'
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  House,
  NotebookPen,
  PenLine,
  Search,
  Type,
  Settings,
  User,
  Palette,
  Puzzle,
  MessageCircle,
  TriangleAlert,
  Check,
  RotateCcw,
  Pencil,
  Eye,
  Trash,
  Lock,
  LockOpen
} from '../../icon'

const ENTRIES: Array<{ kind: TabKind; icon: typeof Calendar }> = [
  { kind: 'schedule', icon: Calendar },
  { kind: 'notes', icon: NotebookPen },
  { kind: 'essays', icon: PenLine },
  { kind: 'search', icon: Search },
  { kind: 'dict', icon: Type },
  { kind: 'models', icon: Puzzle },
  { kind: 'prefs', icon: Palette },
  { kind: 'personal', icon: User },
  { kind: 'settings', icon: Settings },
  { kind: 'trash', icon: Trash }
]

const CMDS = (): string[] => [t('home.cmd.0'), t('home.cmd.1'), t('home.cmd.2'), t('home.cmd.3')]

function greeting(): string {
  const h = new Date().getHours()
  if (h < 6) return t('home.greet.night')
  if (h < 12) return t('home.greet.morning')
  if (h < 14) return t('home.greet.noon')
  if (h < 18) return t('home.greet.afternoon')
  return t('home.greet.evening')
}

export default function HomePanel() {
  const today = todayIso()

  const overdueCount = createMemo(
    () => schedule().filter((s) => !s.done && isIsoDay(s.day) && s.day < today).length
  )
  const recentConvs = createMemo<ConversationMeta[]>(() =>
    [...conversations()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5)
  )

  const [viewMonth, setViewMonth] = createSignal<Date>(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  )
  const [selDay, setSelDay] = createSignal<string>(today)

  const byDay = createMemo<Map<string, ScheduleRow[]>>(() => {
    const m = new Map<string, ScheduleRow[]>()
    for (const s of schedule()) {
      if (!isIsoDay(s.day)) continue
      const arr = m.get(s.day) ?? []
      arr.push(s)
      m.set(s.day, arr)
    }
    for (const arr of m.values()) arr.sort((a, b) => a.time.localeCompare(b.time))
    return m
  })

  interface CalCell {
    iso: string
    num: number
    inMonth: boolean
    isToday: boolean
  }
  const calCells = createMemo<CalCell[]>(() => {
    const vm = viewMonth()
    const first = new Date(vm.getFullYear(), vm.getMonth(), 1)
    const start = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay())
    const cells: CalCell[] = []
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
      const iso = isoDay(d)
      cells.push({ iso, num: d.getDate(), inMonth: d.getMonth() === vm.getMonth(), isToday: iso === today })
    }
    return cells
  })

  const selItems = createMemo<ScheduleRow[]>(() => byDay().get(selDay()) ?? [])

  const monthLabel = (): string => fmtMonthLabel(viewMonth(), getLocale())
  const selLabel = (): string => {
    const d = parseIsoDay(selDay())
    if (!d) return selDay()
    const base = monthDay(d, getLocale())
    const rel = relDay(selDay(), today, getLocale())
    return rel === base ? base : `${base} · ${rel}`
  }
  function goMonth(n: number): void {
    const d = viewMonth()
    setViewMonth(new Date(d.getFullYear(), d.getMonth() + n, 1))
  }
  function goToday(): void {
    const d = new Date()
    setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1))
    setSelDay(today)
  }
  function pickDay(iso: string, inMonth: boolean): void {
    setSelDay(iso)
    if (!inMonth) {
      const d = parseIsoDay(iso)
      if (d) setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1))
    }
  }

  const todayLabel = (): string => {
    return fullDayLabel(new Date(), getLocale())
  }
  const headTitle = (): string => {
    const n = profile()?.name?.trim()
    return n ? t('home.headNamed', { greet: greeting(), name: n }) : greeting()
  }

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

  const ro = (): boolean => system()?.readonly === true

  async function onLockSch(id: number, locked: boolean): Promise<void> {
    try {
      await toggleItemLock('schedule', id, !locked)
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function openConv(id: number): Promise<void> {
    try {
      await unwrap(api().convSwitch(id))
    } catch (e) {
      toast(errText(e), true)
      return
    }
    setCurrentConvId(id)
    await refreshMessages()
  }

  async function run(cmd: string): Promise<void> {
    try {
      await sendAndOpen(cmd, null)
    } catch (e) {
      toast(errText(e), true)
    }
  }

  return (
    <div class="home">
      <div class="home-head">
        <div>
          <h2>{headTitle()}</h2>
          <div class="desc">{todayLabel()}</div>
        </div>
        <Show when={overdueCount() > 0}>
          <div class="home-warn" onClick={() => openTab({ kind: 'schedule', titleKey: 'nav.schedule' })}>
            <TriangleAlert /> {t('home.overdue', { n: overdueCount() })}
          </div>
        </Show>
      </div>

      <div class="home-grid">
        <div class="home-col">
          <section class="home-card">
            <div class="hc-head">
              <span class="hc-t"><Calendar /> {monthLabel()}</span>
              <span class="hc-nav">
                <button title={t('home.calPrev')} onClick={() => goMonth(-1)}>
                  <ChevronLeft />
                </button>
                <button title={t('home.calToday')} onClick={goToday}>
                  <House />
                </button>
                <button title={t('home.calNext')} onClick={() => goMonth(1)}>
                  <ChevronRight />
                </button>
                <span class="hc-more" onClick={() => openTab({ kind: 'schedule', titleKey: 'nav.schedule' })}>{t('home.calAll')}</span>
              </span>
            </div>
            <div class="cal">
              <div class="cal-wd">
                <For each={[0, 1, 2, 3, 4, 5, 6]}>{(i) => <span>{t(`home.wd.${i}`)}</span>}</For>
              </div>
              <div class="cal-grid">
                <For each={calCells()}>
                  {(c) => (
                    <div
                      class={
                        'cal-d' +
                        (c.inMonth ? '' : ' out') +
                        (c.isToday ? ' today' : '') +
                        (c.iso === selDay() ? ' sel' : '')
                      }
                      onClick={() => pickDay(c.iso, c.inMonth)}
                    >
                      <span class="num">{c.num}</span>
                      <span class="dots">
                        <For each={(byDay().get(c.iso) ?? []).slice(0, 3)}>
                          {(s) => (
                            <i class={'dot' + (s.done ? ' done' : s.day < today ? ' late' : '')} />
                          )}
                        </For>
                      </span>
                    </div>
                  )}
                </For>
              </div>
            </div>
            <div class="cal-day">
              <div class="cal-day-h">{selLabel()}</div>
              <Show when={selItems().length > 0} fallback={<div class="hc-empty">{t('home.calEmpty')}</div>}>
                <For each={selItems()}>
                  {(s) => (
                    <div class={'sch obj' + (s.done ? ' done' : '') + (s.locked ? ' locked' : '')}>
                      <div class="tl">
                        <div class="hh">{s.time}</div>
                        <div class="dd">{relDay(s.day, today, getLocale())}</div>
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
                          onClick={() => void onLockSch(s.id, s.locked === true)}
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
              </Show>
            </div>
          </section>

          <section class="home-card">
            <div class="hc-head">
              <span class="hc-t"><MessageCircle /> {t('home.recentConvs')}</span>
            </div>
            <Show
              when={recentConvs().length > 0}
              fallback={
                <div class="hc-empty">{t('home.noConvs')}</div>
              }
            >
              <For each={recentConvs()}>
                {(c) => (
                  <div
                    class={'hc-conv' + (c.id === currentConvId() ? ' cur' : '')}
                    onClick={() => void openConv(c.id)}
                  >
                    <div class="t">{c.title}</div>
                    <div class="m">
                      {fullStamp(c.updatedAt)} · {t('home.convMsgs', { n: c.msgCount })}
                    </div>
                  </div>
                )}
              </For>
            </Show>
          </section>
        </div>

        <div class="home-col">
          <section class="home-card">
            <div class="hc-head">
              <span class="hc-t"><Puzzle /> {t('home.entries')}</span>
            </div>
            <div class="home-entries">
              <For each={ENTRIES}>
                {(e) => (
                  <div class="he" onClick={() => openTab({ kind: e.kind, titleKey: `nav.${e.kind}` })}>
                    <span class="he-i">
                      <Dynamic component={e.icon} />
                    </span>
                    <span class="he-b">
                      <span class="t">{t(`home.entry.${e.kind}.title`)}</span>
                      <span class="d">{t(`home.entry.${e.kind}.desc`)}</span>
                    </span>
                  </div>
                )}
              </For>
            </div>
          </section>

          <section class="home-card">
            <div class="hc-head">
              <span class="hc-t"><NotebookPen /> {t('home.stats')}</span>
            </div>
            <div class="home-stats">
              <div class="hs" onClick={() => openTab({ kind: 'schedule', titleKey: 'nav.schedule' })}>
                <div class="v">{schedule().length}</div>
                <div class="k">{t('kind.schedule')}</div>
              </div>
              <div class="hs" onClick={() => openTab({ kind: 'notes', titleKey: 'nav.notes' })}>
                <div class="v">{notes().length}</div>
                <div class="k">{t('kind.notes')}</div>
              </div>
              <div class="hs" onClick={() => openTab({ kind: 'essays', titleKey: 'nav.essays' })}>
                <div class="v">{essays().length}</div>
                <div class="k">{t('kind.essays')}</div>
              </div>
            </div>
          </section>

          <section class="home-card">
            <div class="hc-head">
              <span class="hc-t"><PenLine /> {t('home.trySay')}</span>
            </div>
            <div class="home-cmds">
              <For each={CMDS()}>
                {(cmd) => (
                  <div class="cmd2" onClick={() => void run(cmd)}>
                    {cmd}
                  </div>
                )}
              </For>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
