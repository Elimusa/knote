import { createSignal, For, Show, onMount, onCleanup } from 'solid-js'
import type { TabKind } from '../preload/types'
import { tabs, activeTabId, switchTab, closeTab, openTab, profile, schedule, notes, essays, trash } from '../store'
import { t } from '../i18n'
import { TabIcon, X, Settings, User, Palette, Puzzle, Info, Trash } from '../icon'

function countOf(kind: TabKind): number | null {
  if (kind === 'schedule') return schedule().length
  if (kind === 'notes') return notes().length
  if (kind === 'essays') return essays().length
  if (kind === 'trash') return trash().length
  return null
}

export default function TabBar() {
  const [menuOpen, setMenuOpen] = createSignal(false)
  let root: HTMLDivElement | undefined

  onMount(() => {
    const onDocClick = (e: MouseEvent): void => {
      if (menuOpen() && root && !root.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onKey)
    onCleanup(() => {
      document.removeEventListener('click', onDocClick)
      document.removeEventListener('keydown', onKey)
    })
  })

  const avatarChar = (): string => {
    const p = profile()
    const n = p?.name?.trim()
    return n ? n.charAt(0).toUpperCase() : 'U'
  }
  const avatarStyle = (): Record<string, string> | undefined => {
    const a = profile()?.avatar
    return a ? { 'background-image': 'url(' + a + ')' } : undefined
  }

  function openSettingsTab(kind: TabKind, titleKey: string): void {
    openTab({ kind, titleKey })
    setMenuOpen(false)
  }

  return (
    <div class="right-top" ref={root}>
      <div class="tabs">
        <For each={tabs()}>
          {(tab) => (
            <div
              class={
                'tab' +
                (tab.id === activeTabId() ? ' active' : '') +
                (tab.kind === 'home' ? ' pinned' : '')
              }
              onClick={() => void switchTab(tab.id)}
            >
              <span class="ti"><TabIcon kind={tab.kind} /></span>
              <span>{t(tab.titleKey, tab.titleParams)}</span>
              <Show when={countOf(tab.kind) != null && !(tab.kind === 'trash' && countOf(tab.kind) === 0)}>
                <span class="n">{countOf(tab.kind)}</span>
              </Show>
              <Show when={tab.kind !== 'home'}>
                <span
                  class={tab.dirty ? 'x dirty' : 'x'}
                  title={tab.dirty ? t('editor.dirtyHint') : t('tab.close')}
                  onClick={(e) => {
                    e.stopPropagation()
                    void closeTab(tab.id)
                  }}
                >
                  <Show when={tab.dirty}>
                    <span class="dot" />
                  </Show>
                  <span class="xic">
                    <X />
                  </span>
                </span>
              </Show>
            </div>
          )}
        </For>
      </div>

      <div class="avatar" title={t('tab.menu')} style={avatarStyle()} onClick={() => setMenuOpen((v) => !v)}>
        <Show when={!profile()?.avatar}>{avatarChar()}</Show>
      </div>

      <Show when={menuOpen()}>
        <div class="pop open">
          <div class="pop-item" onClick={() => openSettingsTab('settings', 'nav.settings')}>
            <span class="ico"><Settings /></span>
            <span class="lbl">{t('nav.settings')}</span>
          </div>
          <div class="pop-item" onClick={() => openSettingsTab('personal', 'nav.personal')}>
            <span class="ico"><User /></span>
            <span class="lbl">{t('nav.personal')}</span>
          </div>
          <div class="pop-item" onClick={() => openSettingsTab('prefs', 'nav.prefs')}>
            <span class="ico"><Palette /></span>
            <span class="lbl">{t('nav.prefs')}</span>
          </div>
          <div class="pop-sep"></div>
          <div class="pop-item" onClick={() => openSettingsTab('models', 'nav.models')}>
            <span class="ico"><Puzzle /></span>
            <span class="lbl">{t('nav.models')}</span>
          </div>
          <div class="pop-sep"></div>
          <div class="pop-item" onClick={() => openSettingsTab('about', 'nav.about')}>
            <span class="ico"><Info /></span>
            <span class="lbl">{t('nav.about')}</span>
          </div>
          <div class="pop-item" onClick={() => openSettingsTab('trash', 'nav.trash')}>
            <span class="ico"><Trash /></span>
            <span class="lbl">{t('nav.trash')}</span>
            <Show when={trash().length > 0}>
              <span class="n">{trash().length}</span>
            </Show>
          </div>
        </div>
      </Show>
    </div>
  )
}
