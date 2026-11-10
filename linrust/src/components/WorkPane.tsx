import { Match, Show, Switch } from 'solid-js'
import { tabs, activeTabId } from '../store'
import HomePanel from './panels/HomePanel'
import SchedulePanel from './panels/SchedulePanel'
import NotesPanel from './panels/NotesPanel'
import EssaysPanel from './panels/EssaysPanel'
import NoteEditPanel from './panels/NoteEditPanel'
import EssayEditPanel from './panels/EssayEditPanel'
import ReadPanel from './panels/ReadPanel'
import SearchPanel from './panels/SearchPanel'
import WebResultPanel from './panels/WebResultPanel'
import SettingsPanel from './panels/SettingsPanel'
import DictPanel from './panels/DictPanel'
import WebPanel from './panels/WebPanel'
import PersonalPanel from './panels/PersonalPanel'
import PrefsPanel from './panels/PrefsPanel'
import ModelsPanel from './panels/ModelsPanel'
import AboutPanel from './panels/AboutPanel'
import TrashPanel from './panels/TrashPanel'

export default function WorkPane() {
  return (
    <Show when={tabs().find((t) => t.id === activeTabId())} fallback={<HomePanel />}>
      {(tab) => (
        <Switch fallback={<HomePanel />}>
          <Match when={tab().kind === 'home'}>
            <HomePanel />
          </Match>
          <Match when={tab().kind === 'schedule'}>
            <SchedulePanel />
          </Match>
          <Match when={tab().kind === 'notes'}>
            <NotesPanel />
          </Match>
          <Match when={tab().kind === 'essays'}>
            <EssaysPanel />
          </Match>
          <Match when={tab().kind === 'noteedit'}>
            <NoteEditPanel tabId={tab().id} itemId={tab().itemId ?? null} draft={tab().draft} />
          </Match>
          <Match when={tab().kind === 'essayedit'}>
            <EssayEditPanel tabId={tab().id} itemId={tab().itemId ?? null} draft={tab().draft} />
          </Match>
          <Match when={tab().kind === 'noteread' && tab().itemId != null}>
            <ReadPanel kind="notes" itemId={tab().itemId!} />
          </Match>
          <Match when={tab().kind === 'essayread' && tab().itemId != null}>
            <ReadPanel kind="essays" itemId={tab().itemId!} />
          </Match>
          <Match when={tab().kind === 'search'}>
            <SearchPanel query={tab().query ?? ''} />
          </Match>
          <Match when={tab().kind === 'webresult'}>
            <WebResultPanel query={tab().query ?? ''} msgId={tab().msgId} />
          </Match>
          <Match when={tab().kind === 'settings'}>
            <SettingsPanel />
          </Match>
          <Match when={tab().kind === 'dict'}>
            <DictPanel />
          </Match>
          <Match when={tab().kind === 'web'}>
            <WebPanel />
          </Match>
          <Match when={tab().kind === 'personal'}>
            <PersonalPanel />
          </Match>
          <Match when={tab().kind === 'prefs'}>
            <PrefsPanel />
          </Match>
          <Match when={tab().kind === 'models'}>
            <ModelsPanel />
          </Match>
          <Match when={tab().kind === 'about'}>
            <AboutPanel />
          </Match>
          <Match when={tab().kind === 'trash'}>
            <TrashPanel />
          </Match>
        </Switch>
      )}
    </Show>
  )
}
