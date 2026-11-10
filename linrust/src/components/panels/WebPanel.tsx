import { createSignal, For, Show, onMount } from 'solid-js'
import {
  api,
  unwrap,
  toast,
  openTab,
  openWebAdd,
  openWebEdit,
  system,
  webConfig,
  refreshWeb
} from '../../store'
import type { WebEntry } from '../../preload/types'
import { daucusConfirm } from '../../daucus'
import { Settings, ChevronRight, Globe, Plus, Power, Check, Pencil, Trash, List } from '../../icon'
import { t, errText } from '../../i18n'

export default function WebPanel() {
  const [providerLabels, setProviderLabels] = createSignal<Record<string, string>>({})
  const [webTesting, setWebTesting] = createSignal(false)
  const ro = (): boolean => system()?.readonly === true

  onMount(() => {
    void (async () => {
      try {
        await refreshWeb()
        const r = await unwrap(api().webProviders())
        const m: Record<string, string> = {}
        for (const p of r.providers) m[p.id] = p.label
        setProviderLabels(m)
      } catch (e) {
        toast(errText(e), true)
      }
    })()
  })

  const items = (): WebEntry[] => webConfig()?.items ?? []
  const current = (): WebEntry | undefined => {
    const c = webConfig()
    return c?.items.find((x) => x.id === c?.currentId)
  }
  async function webSetCurrent(id: number): Promise<void> {
    try {
      await unwrap(api().webSetCurrent(id))
      await refreshWeb()
      toast(t('settings.webSetCurrentOk'))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function webToggle(id: number, enabled: boolean): Promise<void> {
    const e = items().find((x) => x.id === id)
    if (!e) return
    try {
      await unwrap(api().webEntrySave({ id, provider: e.provider, key: e.key, endpoint: e.endpoint, enabled }))
      await refreshWeb()
      toast(t('settings.webToggleOk'))
    } catch (err) {
      toast(errText(err), true)
    }
  }

  async function webRemove(id: number): Promise<void> {
    const e = items().find((x) => x.id === id)
    const ok = await daucusConfirm({
      title: t('settings.webRemoveTitle'),
      message: t('settings.webRemoveMsg', { name: providerLabels()[e?.provider ?? ''] ?? e?.provider ?? '' }),
      okText: t('settings.webRemoveOk'),
      kind: 'danger'
    })
    if (!ok) return
    try {
      await unwrap(api().webEntryDelete(id))
      await refreshWeb()
      toast(t('settings.webRemoved'))
    } catch (err) {
      toast(errText(err), true)
    }
  }

  async function webTest(): Promise<void> {
    const cur = current()
    if (!cur || !cur.enabled) {
      toast(t('settings.webTestNeedCurrent'), true)
      return
    }
    setWebTesting(true)
    try {
      const r = await unwrap(api().webTest())
      toast(t('settings.webTestOk', { ms: r.ms, count: r.count }))
    } catch (e) {
      toast(errText(e), true)
    } finally {
      setWebTesting(false)
    }
  }

  return (
    <div class="page">
      <div class="crumb">
        <button class="crumb-link" onClick={() => openTab({ kind: 'settings', titleKey: 'nav.settings' })}>
          <Settings /> {t('nav.settings')}
        </button>
        <span class="crumb-sep"><ChevronRight /></span>
        <span class="crumb-cur">{t('nav.web')}</span>
      </div>

      <div class="panel-head ph-row">
        <div>
          <h2><Globe /> {t('nav.web')}</h2>
          <div class="desc">
            {t('webtab.countDesc', {
              n: items().length,
              cur: current() ? (providerLabels()[current()?.provider ?? ''] ?? current()?.provider ?? '') : t('webtab.noCurrent')
            })}
          </div>
        </div>
        <span>
          <button class="btn primary" disabled={ro()} onClick={openWebAdd}>
            <Plus /> {t('webtab.add')}
          </button>{' '}
          <button class="btn" disabled={items().length === 0 || webTesting()} onClick={() => void webTest()}>
            <Power /> {webTesting() ? t('settings.webTesting') : t('settings.webTest')}
          </button>
        </span>
      </div>

      <div class="callout" style={{ 'margin-bottom': '16px' }}>
        <span class="i"><Globe /></span>
        <span>{t('webtab.callout')}</span>
      </div>

      <div class="sec-card">
        <div class="sc-h">
          <List /> {t('webtab.listTitle')}
          <span class="sc-n">{items().length}</span>
        </div>
        <Show
          when={items().length > 0}
          fallback={
            <div class="empty sm">
              <div class="ic"><Globe /></div>
              <div innerHTML={t('webtab.empty')} />
            </div>
          }
        >
          <div class="web-list">
            <For each={items()}>
              {(e) => (
                <div class="web-item" classList={{ cur: e.id === webConfig()?.currentId }}>
                  <span class="wi-p">
                    <Globe /> {providerLabels()[e.provider] ?? e.provider}
                    <Show when={e.id === webConfig()?.currentId}>
                      <span class="badge">{t('settings.webCurrent')}</span>
                    </Show>
                    <Show when={!e.enabled}>
                      <span class="tag-off">{t('settings.webDisabled')}</span>
                    </Show>
                  </span>
                  <span class="wi-k mono">{e.endpoint || t('webtab.defaultEndpoint')} · {e.key}</span>
                  <span class="wi-a">
                    <button
                      class="iconbtn"
                      title={t(e.enabled ? 'settings.webDisable' : 'settings.webEnable')}
                      disabled={ro()}
                      onClick={() => void webToggle(e.id, !e.enabled)}
                    >
                      <Power />
                    </button>
                    <Show when={e.id !== webConfig()?.currentId}>
                      <button
                        class="iconbtn"
                        title={t('settings.webSetCurrent')}
                        disabled={ro()}
                        onClick={() => void webSetCurrent(e.id)}
                      >
                        <Check />
                      </button>
                    </Show>
                    <button class="iconbtn" title={t('common.edit')} disabled={ro()} onClick={() => openWebEdit(e.id)}>
                      <Pencil />
                    </button>
                    <button class="iconbtn del" title={t('settings.webRemove')} disabled={ro()} onClick={() => void webRemove(e.id)}>
                      <Trash />
                    </button>
                  </span>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>
    </div>
  )
}
