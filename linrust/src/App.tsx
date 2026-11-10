import { onMount, onCleanup, createSignal, Show } from 'solid-js'
import { listen } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'
import ChatTop from './components/ChatTop'
import MessageList from './components/MessageList'
import Composer from './components/Composer'
import OfflineBanner from './components/OfflineBanner'
import ReadOnlyBanner from './components/ReadOnlyBanner'
import TabBar from './components/TabBar'
import WorkPane from './components/WorkPane'
import ModelFormModal from './components/ModelFormModal'
import WebFormModal from './components/WebFormModal'
import ScheduleDrawer from './components/ScheduleDrawer'
import ScheduleViewDrawer from './components/ScheduleViewDrawer'
import DirGate from './components/DirGate'
import { DaucusHost } from './daucus'
import {
  refreshProfile,
  refreshModels,
  refreshConversations,
  refreshMessages,
  refreshData,
  refreshSystem,
  ensureDb,
  setStartupError,
  initChatStream,
  modelFormOpen,
  webFormOpen,
  drawerScheduleId,
  detailScheduleId,
  profile,
  system,
  tabs,
  scheduleDirty
} from './store'
import { applyTheme } from './theme'
import { t, errText } from './i18n'

export default function App() {
  const [quitAsk, setQuitAsk] = createSignal(false)
  onMount(() => {
    let unlisten: (() => void) | undefined
    void listen('close-requested', () => {
      setQuitAsk(true)
    }).then((fn) => {
      unlisten = fn
    })
    onCleanup(() => unlisten?.())
  })

  onMount(() => {
    initChatStream()
    void (async () => {
      try {
        const sys = await refreshSystem()
        if (sys.dataDir) {
          try {
            await ensureDb()
          } catch (e) {
            setStartupError(errText(e))
          }
        }
        const s2 = await refreshSystem()
        if (s2.dbOpen) {
          await Promise.all([refreshProfile(), refreshModels(), refreshConversations(), refreshData()])
          await refreshMessages()
          const p = profile()
          if (p) applyTheme(p.theme, p.customThemes)
        }
      } catch (e) {
        console.error(e)
      }
    })()
  })

  return (
    <div class="app">
      <aside class="chat">
        <ChatTop />
        <ReadOnlyBanner />
        <OfflineBanner />
        <MessageList />
        <Composer />
      </aside>
      <section class="right">
        <TabBar />
        <div class="tab-content">
          <WorkPane />
        </div>
      </section>

      <Show when={modelFormOpen()}>
        <ModelFormModal />
      </Show>

      <Show when={webFormOpen()}>
        <WebFormModal />
      </Show>

      <Show when={drawerScheduleId() != null}>
        <ScheduleDrawer />
      </Show>

      <Show when={detailScheduleId() != null}>
        <ScheduleViewDrawer />
      </Show>

      <Show when={system() != null && !system()?.dbOpen}>
        <DirGate />
      </Show>

      <Show when={quitAsk()}>
        <div
          class="mask open"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQuitAsk(false)
          }}
        >
          <div class="modal" style={{ width: '400px' }}>
            <div class="modal-h">
              <h2>
                {tabs().some((tb) => tb.dirty) || scheduleDirty()
                  ? t('quit.title')
                  : t('quit.titleClean')}
              </h2>
              <div class="cl" onClick={() => setQuitAsk(false)}>
                ×
              </div>
            </div>
            <div class="modal-b">
              <Show when={tabs().some((tb) => tb.dirty) || scheduleDirty()}>
                <p>{t('quit.body')}</p>
              </Show>
            </div>
            <div class="modal-f">
              <button class="btn" onClick={() => setQuitAsk(false)}>
                {t('quit.cancel')}
              </button>
              <button class="btn danger-fill" onClick={() => void invoke('app_quit')}>
                {t('quit.confirm')}
              </button>
            </div>
          </div>
        </div>
      </Show>

      <DaucusHost />
    </div>
  )
}
