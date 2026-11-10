import { Show } from 'solid-js'
import { system } from '../store'
import { t } from '../i18n'
import { Lock } from '../icon'

export default function ReadOnlyBanner() {
  return (
    <Show when={system()?.readonly === true}>
      <div class="offline-banner misconfigured readonly-banner" role="alert">
        <span class="ob-ic"><Lock /></span>
        <div class="ob-tx">
          <div class="ob-ti">{t('ro.title')}</div>
          <div class="ob-bd">
            {t('ro.reason', {
              data: system()?.readonlyVersions?.dataVersion ?? '?',
              app: system()?.readonlyVersions?.appVersion ?? '?'
            })}
          </div>
        </div>
      </div>
    </Show>
  )
}
