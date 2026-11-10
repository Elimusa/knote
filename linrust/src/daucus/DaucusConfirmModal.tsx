import { onMount, onCleanup } from 'solid-js'
import DaucusModal from './DaucusModal'
import DaucusText from './DaucusText'
import { t } from '../i18n'
import type { DaucusConfirmOptions } from './types'

export interface DaucusConfirmModalProps {
  options: DaucusConfirmOptions
  onOk: () => void
  onCancel: () => void
}

export default function DaucusConfirmModal(props: DaucusConfirmModalProps) {
  let okRef: HTMLButtonElement | undefined
  const danger = () => props.options.kind === 'danger'

  onMount(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault()
        props.onOk()
      }
    }
    document.addEventListener('keydown', onKey)
    okRef?.focus()
    onCleanup(() => document.removeEventListener('keydown', onKey))
  })

  return (
    <DaucusModal
      title={props.options.title}
      kind={props.options.kind ?? 'warn'}
      width={440}
      onClose={props.onCancel}
      footer={
        <>
          <button class="btn" onClick={props.onCancel}>
            {props.options.cancelText ?? t('daucus.cancel')}
          </button>
          <button ref={okRef} class={'btn primary' + (danger() ? ' danger-fill' : '')} onClick={props.onOk}>
            {props.options.okText ?? t('daucus.ok')}
          </button>
        </>
      }
    >
      <DaucusText text={props.options.message} />
    </DaucusModal>
  )
}
