import { Show } from 'solid-js'
import { profile, models, currentModelId, schedule, notes, essays, trash, system } from '../../store'
import { t } from '../../i18n'
import { Info } from '../../icon'
import logoUrl from '../../logo.svg'

const STACK = ['Tauri 2', 'Rust', 'SolidJS', 'SQLite (rusqlite)', 'SQLite FTS5', 'jieba-rs', 'tracing']

export default function AboutPanel() {
  const plat = (): string => {
    const ua = navigator.userAgent
    if (/Windows/.test(ua)) return 'Windows'
    if (/Mac/.test(ua)) return 'macOS'
    if (/Linux/.test(ua)) return 'Linux'
    return t('about.unknownPlat')
  }
  const cur = () => models().find((m) => m.id === currentModelId())

  return (
    <div class="page">
      <div class="panel-head">
        <h2><Info /> {t('about.title')}</h2>
      </div>
      <div class="about">
        <img class="about-logo" src={logoUrl} alt="Knote logo" draggable={false} />
        <h2>Knote</h2>
        <div class="ver">v{system()?.appVersion ?? t('about.unknownVer')}</div>
        <div class="stack">
          {STACK.map((s) => (
            <span>{s}</span>
          ))}
        </div>
        <p>{t('about.intro')}</p>
        <div class="fsec">{t('about.sysInfo')}</div>
        <div class="kv">
          <span class="k">{t('about.platform')}</span>
          <span class="v">{plat()}</span>
        </div>
        <div class="kv">
          <span class="k">{t('about.dataDir')}</span>
          <span class="v">{system()?.dataDir || t('about.notSet')}</span>
        </div>
        <div class="kv">
          <span class="k">{t('about.localItems')}</span>
          <span class="v">
            {t('about.counts', { sch: schedule().length, notes: notes().length, essays: essays().length, trash: trash().length })}
          </span>
        </div>
        <div class="kv">
          <span class="k">{t('about.currentModel')}</span>
          <span class="v">
            <Show when={cur()} fallback={t('about.noModel')}>
              {(m) => `${m().name} / ${m().model}`}
            </Show>
          </span>
        </div>
      </div>
    </div>
  )
}
