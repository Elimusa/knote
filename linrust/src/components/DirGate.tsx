import { createSignal, Show } from 'solid-js'
import {
  api,
  unwrap,
  setSystemDir,
  ensureDb,
  refreshSystem,
  startupError,
  setStartupError,
  toast
} from '../store'
import { t, errText } from '../i18n'
import { Folder } from '../icon'

export default function DirGate() {
  const [hint, setHint] = createSignal('')
  const [busy, setBusy] = createSignal(false)

  async function pick(): Promise<void> {
    setBusy(true)
    setHint('')
    try {
      const r = await unwrap(api().pickDir())
      if (!r.dir) {
        setHint(t('gate.cancelled'))
        return
      }
      await setSystemDir(r.dir)
      await ensureDb()
      await refreshSystem()
      setStartupError(null)
      toast(t('gate.set'))
    } catch (e) {
      setHint(errText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div class="mask open">
      <div class="modal" style={{ width: '460px' }}>
        <div class="modal-h">
          <h2>{t('gate.title')}</h2>
        </div>
        <div class="modal-b">
          <Show when={startupError()}>
            <div class="frow" style={{ 'margin-bottom': '10px' }}>
              <div class="hint" style={{ color: 'var(--danger)' }}>
                {t('gate.unreachable', { err: startupError() ?? '' })}
              </div>
            </div>
          </Show>
          <div class="callout">
            <span class="i"><Folder /></span>
            <span>
              {t('gate.callout')}
            </span>
          </div>
          <Show when={hint()}>
            <div class="frow" style={{ 'margin-top': '10px' }}>
              <div class="hint" style={{ color: 'var(--danger)' }}>
                {hint()}
              </div>
            </div>
          </Show>
        </div>
        <div class="modal-f">
          <button class="btn primary" disabled={busy()} onClick={() => void pick()}>
            {t('gate.pick')}
          </button>
        </div>
      </div>
    </div>
  )
}
