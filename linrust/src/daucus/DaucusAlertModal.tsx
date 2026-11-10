import DaucusModal from './DaucusModal'
import DaucusText from './DaucusText'
import { t } from '../i18n'
import type { DaucusAlertOptions } from './types'

export interface DaucusAlertModalProps {
  options: DaucusAlertOptions
  onOk: () => void
}

export default function DaucusAlertModal(props: DaucusAlertModalProps) {
  return (
    <DaucusModal
      title={props.options.title}
      kind={props.options.kind ?? 'info'}
      width={420}
      onClose={props.onOk}
      footer={
        <button class={'btn ' + (props.options.kind === 'danger' ? 'danger' : 'primary')} onClick={props.onOk}>
          {props.options.okText ?? t('daucus.gotIt')}
        </button>
      }
    >
      <DaucusText text={props.options.message} />
    </DaucusModal>
  )
}
