import { List, LayoutGrid } from '../icon'
import { t } from '../i18n'
import type { PanelView } from '../store'

export default function ViewToggle(props: { mode: () => PanelView; onChange: (m: PanelView) => void }) {
  return (
    <span class="view-toggle">
      <button class={props.mode() === 'list' ? 'on' : ''} title={t('view.list')} onClick={() => props.onChange('list')}>
        <List />
      </button>
      <button class={props.mode() === 'card' ? 'on' : ''} title={t('view.card')} onClick={() => props.onChange('card')}>
        <LayoutGrid />
      </button>
    </span>
  )
}
