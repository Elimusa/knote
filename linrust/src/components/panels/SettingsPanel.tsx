import { createSignal, For, Show, onMount } from 'solid-js'
import {
  api,
  unwrap,
  toast,
  openTab,
  profile,
  system,
  models,
  webConfig,
  refreshWeb,
  refreshProfile,
  refreshModels,
  refreshSystem,
  ensureDb,
  setSystemDir,
  setStartupError,
  refreshConversations,
  refreshData,
  refreshMessages
} from '../../store'
import { applyTheme } from '../../theme'
import { daucusConfirm } from '../../daucus'
import { Settings, Lock, Folder, Bot, Globe, ChevronRight, Search, Save } from '../../icon'
import { t, errText } from '../../i18n'

export default function SettingsPanel() {
  const [defaultModelId, setDefaultModelId] = createSignal<number | null>(profile()?.defaultModelId ?? null)
  const [llmTimeout, setLlmTimeout] = createSignal<number>(profile()?.llmTimeout ?? 60)
  const [semEnabled, setSemEnabled] = createSignal<boolean>(profile()?.semEnabled ?? true)
  const semReady = (): boolean => system()?.semReady === true
  const [webConfirm, setWebConfirm] = createSignal<boolean>(webConfig()?.confirmBeforeWeb ?? false)
  const [webRoundsDraft, setWebRoundsDraft] = createSignal<string>(String(webConfig()?.maxRounds ?? 3))
  const [dictCount, setDictCount] = createSignal(0)

  onMount(() => {
    void (async () => {
      try {
        try {
          await refreshWeb()
          setWebConfirm(webConfig()?.confirmBeforeWeb ?? false)
          setWebRoundsDraft(String(webConfig()?.maxRounds ?? 3))
        } catch { }
        try {
          const d = await unwrap(api().searchDictGet())
          setDictCount(d.words.length)
        } catch { }
      } catch (e) {
        toast(errText(e), true)
      }
    })()
  })

  const ro = (): boolean => system()?.readonly === true

  async function pick(): Promise<void> {
    try {
      const r = await unwrap(api().pickDir())
      if (!r.dir) return
      const old = system()?.dataDir ?? ''
      if (old && old !== r.dir) {
        const ok = await daucusConfirm({
          title: t('settings.switchDirTitle'),
          message: t('settings.switchDirMsg', { old, dir: r.dir }),
          okText: t('settings.switchDirOk'),
          kind: 'warn'
        })
        if (!ok) return
      }
      await setSystemDir(r.dir)
      await ensureDb()
      await refreshSystem()
      setStartupError(null)
      await Promise.all([refreshProfile(), refreshModels(), refreshConversations(), refreshData()])
      await refreshMessages()
      const p = profile()
      if (p) applyTheme(p.theme, p.customThemes)
      toast(t('settings.dirChanged'))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function changeWebCurrent(id: number): Promise<void> {
    try {
      await unwrap(api().webSetCurrent(id))
      await refreshWeb()
      toast(t('settings.webSetCurrentOk'))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function webSaveGlobal(patch: { confirmBeforeWeb?: boolean; maxRounds?: number }): Promise<void> {
    try {
      await unwrap(api().webGlobalSave(patch))
      await refreshWeb()
    } catch (e) {
      toast(errText(e), true)
    }
  }

  function commitWebRounds(): void {
    const n = Number(webRoundsDraft())
    if (!Number.isFinite(n)) {
      setWebRoundsDraft(String(webConfig()?.maxRounds ?? 3))
      return
    }
    const clamped = Math.min(6, Math.max(1, Math.round(n)))
    setWebRoundsDraft(String(clamped))
    if (clamped !== (webConfig()?.maxRounds ?? 3)) void webSaveGlobal({ maxRounds: clamped })
  }

  async function save(): Promise<void> {
    try {
      const p = profile()
      await unwrap(
        api().profileSave({
          name: p?.name ?? '',
          defaultModelId: defaultModelId(),
          currentModelId: p?.currentModelId ?? null,
          currentConvId: p?.currentConvId ?? null,
          theme: p?.theme ?? 'dark',
          customThemes: p?.customThemes ?? [],
          avatar: p?.avatar ?? null,
          lang: p?.lang ?? 'zh-CN',
          llmTimeout: llmTimeout(),
          semEnabled: semEnabled()
        })
      )
      await refreshProfile()
      await refreshModels()
      toast(t('settings.saved'))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  return (
    <div class="page">
      <div class="panel-head">
        <h2><Settings /> {t('nav.settings')}</h2>
        <div class="desc">{t('settings.desc')}</div>
      </div>

      <div class="callout callout-list-block" style={{ 'margin-bottom': '16px' }}>
        <span class="i"><Lock /></span>
        <ol>
          <li>{t('settings.privacy.1')}</li>
          <li>{t('settings.privacy.2')}</li>
          <li>{t('settings.privacy.3')}</li>
        </ol>
      </div>

      <div class="sec-card">
        <div class="sc-h"><Folder /> {t('settings.secStorage')}</div>
        <div class="frow" style={{ 'margin-bottom': '0' }}>
          <label>{t('settings.dataDir')}</label>
          <div class="inrow">
            <input value={system()?.dataDir ?? ''} placeholder={t('settings.dataDirNotSet')} readonly />
            <button class="btn" disabled={ro()} onClick={() => void pick()}>{t('settings.browse')}</button>
          </div>
          <div class="hint">{t('settings.dataDirHint')}</div>
        </div>
      </div>

      <div class="sec-card">
        <div class="sc-h">
          <Bot /> {t('settings.secLlm')}
          <button class="sc-goto" onClick={() => openTab({ kind: 'models', titleKey: 'nav.models' })}>
            {t('settings.gotoModels')} <ChevronRight />
          </button>
        </div>
        <div class="frow">
          <label>{t('settings.defaultModel')}</label>
          <select
            value={defaultModelId() == null ? '' : String(defaultModelId())}
            disabled={ro()}
            onChange={(e) => setDefaultModelId(e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
          >
            <Show
              when={(models() ?? []).length > 0}
              fallback={<option value="">{t('settings.noModels')}</option>}
            >
              <option value="">{t('settings.unspecified')}</option>
              <For each={models() ?? []}>
                {(m) => <option value={String(m.id)}>{m.name}</option>}
              </For>
            </Show>
          </select>
        </div>
        <div class="frow" style={{ 'margin-bottom': '0' }}>
          <label>{t('settings.timeout')}</label>
          <input
            type="number"
            min="5"
            max="300"
            value={llmTimeout()}
            disabled={ro()}
            onInput={(e) => setLlmTimeout(Number(e.currentTarget.value))}
          />
          <div class="hint">{t('settings.timeoutHint')}</div>
        </div>
      </div>

      <div class="sec-card">
        <div class="sc-h">
          <Search /> {t('settings.secSem')}
          <button class="sc-goto" onClick={() => openTab({ kind: 'dict', titleKey: 'nav.dict' })}>
            {dictCount() > 0 ? t('settings.gotoDictWithCount', { n: dictCount() }) : t('settings.gotoDict')}
            <ChevronRight />
          </button>
        </div>
        <div class="frow">
          <label class="chk">
            <input
              type="checkbox"
              checked={semEnabled()}
              disabled={ro() || !semReady()}
              onChange={(e) => setSemEnabled(e.currentTarget.checked)}
            />
            <span>{t('settings.semEnabled')}</span>
          </label>
          <div class="hint">{semReady() ? t('settings.semHint') : t('settings.semStateMissing')}</div>
        </div>
      </div>

      <div class="sec-card">
        <div class="sc-h">
          <Globe /> {t('settings.webSec')}
          <button class="sc-goto" onClick={() => openTab({ kind: 'web', titleKey: 'nav.web' })}>
            {t('settings.gotoWeb')} <ChevronRight />
          </button>
        </div>
        <div class="frow">
          <label>{t('settings.webCurrentLabel')}</label>
          <select
            value={webConfig()?.currentId == null ? '' : String(webConfig()?.currentId)}
            disabled={ro()}
            onChange={(e) => {
              if (e.currentTarget.value !== '') void changeWebCurrent(Number(e.currentTarget.value))
            }}
          >
            <Show
              when={(webConfig()?.items.length ?? 0) > 0}
              fallback={<option value="">{t('settings.webNone')}</option>}
            >
              <option value="">{t('settings.unspecified')}</option>
              <For each={webConfig()?.items ?? []}>
                {(w) => (
                  <option value={String(w.id)}>
                    {w.provider}{w.enabled ? '' : `（${t('settings.webDisabled')}）`}
                  </option>
                )}
              </For>
            </Show>
          </select>
          <div class="hint">{t('settings.webCurrentHint')}</div>
        </div>
        <div class="frow chk">
          <label class="chk">
            <input
              type="checkbox"
              checked={webConfirm()}
              disabled={ro()}
              onChange={(e) => {
                setWebConfirm(e.currentTarget.checked)
                void webSaveGlobal({ confirmBeforeWeb: e.currentTarget.checked })
              }}
            />
            <span>{t('settings.webConfirm')}</span>
          </label>
        </div>
        <div class="frow" style={{ 'margin-bottom': '0' }}>
          <label>{t('settings.webMaxRounds')}</label>
          <input
            type="number"
            min="1"
            max="6"
            step="1"
            value={webRoundsDraft()}
            disabled={ro()}
            onInput={(e) => setWebRoundsDraft(e.currentTarget.value)}
            onBlur={commitWebRounds}
          />
          <div class="hint">{t('settings.webMaxRoundsHint')}</div>
        </div>
      </div>

      <div style={{ 'margin-top': '18px' }}>
        <button class="btn primary" disabled={ro()} onClick={() => void save()}>
          <Save /> {t('settings.save')}
        </button>
      </div>
    </div>
  )
}
