import { Show, createSignal, createEffect, on } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import type { Component } from 'solid-js'
import type { ChatStatus } from '../preload/types'
import { chatStatus, currentModelId, api, unwrap, toast, openTab } from '../store'
import { t, errText } from '../i18n'
import { WifiOff, KeyRound, Hourglass, X } from '../icon'

interface BannerText {
  icon: Component
  titleKey: string
  bodyKey: string
  showGotoModels: boolean
}

const TEXT: Record<Exclude<ChatStatus, 'online'>, BannerText> = {
  offline: {
    icon: WifiOff,
    titleKey: 'ob.offline.title',
    bodyKey: 'ob.offline.body',
    showGotoModels: false
  },
  misconfigured: {
    icon: KeyRound,
    titleKey: 'ob.misconfigured.title',
    bodyKey: 'ob.misconfigured.body',
    showGotoModels: true
  },
  limited: {
    icon: Hourglass,
    titleKey: 'ob.limited.title',
    bodyKey: 'ob.limited.body',
    showGotoModels: false
  }
}

export default function OfflineBanner() {
  const [dismissed, setDismissed] = createSignal(false)
  const [busy, setBusy] = createSignal(false)

  createEffect(on(chatStatus, () => setDismissed(false)))

  async function retry(): Promise<void> {
    const id = currentModelId()
    if (id == null) {
      toast(t('ob.noModel'), true)
      openTab({ kind: 'models', titleKey: 'nav.models' })
      return
    }
    setBusy(true)
    try {
      const r = await unwrap(api().modelTest(id))
      toast(t('ob.recovered', { ms: r.ms }))
    } catch (e) {
      toast(errText(e), true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Show when={chatStatus() !== 'online' && !dismissed()}>
      {(() => {
        const bt = TEXT[chatStatus() as Exclude<ChatStatus, 'online'>]
        return (
          <div class={'offline-banner ' + chatStatus()}>
            <span class="ob-ic"><Dynamic component={bt.icon} /></span>
            <div class="ob-tx">
              <div class="ob-ti">{t(bt.titleKey)}</div>
              <div class="ob-bd">{t(bt.bodyKey)}</div>
            </div>
            <div class="ob-ac">
              <Show when={bt.showGotoModels}>
                <button class="ob-btn" onClick={() => openTab({ kind: 'models', titleKey: 'nav.models' })}>
                  {t('ob.goModels')}
                </button>
              </Show>
              <button class="ob-btn primary" disabled={busy()} onClick={() => void retry()}>
                {busy() ? t('ob.testing') : t('ob.retry')}
              </button>
              <button class="ob-x" title={t('ob.dismiss')} onClick={() => setDismissed(true)}>
                <X />
              </button>
            </div>
          </div>
        )
      })()}
    </Show>
  )
}
