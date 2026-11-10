import { Show } from 'solid-js'
import { daucusCurrent, daucusClose } from './store'
import DaucusAlertModal from './DaucusAlertModal'
import DaucusConfirmModal from './DaucusConfirmModal'
import DaucusFormModal from './DaucusFormModal'
import DaucusMessagePop from './DaucusMessagePop'
import './daucus.css'

export default function DaucusHost() {
  return (
    <>
      <Show when={daucusCurrent()} keyed>
        {(r) => {
          if (r.kind === 'alert' && r.alert) {
            return <DaucusAlertModal options={r.alert} onOk={() => daucusClose(r.id, undefined)} />
          }
          if (r.kind === 'confirm' && r.confirm) {
            return (
              <DaucusConfirmModal
                options={r.confirm}
                onOk={() => daucusClose(r.id, true)}
                onCancel={() => daucusClose(r.id, false)}
              />
            )
          }
          if (r.kind === 'form' && r.form) {
            return (
              <DaucusFormModal
                options={r.form}
                onSubmit={(values) => daucusClose(r.id, values)}
                onCancel={() => daucusClose(r.id, null)}
              />
            )
          }
          return null
        }}
      </Show>
      <DaucusMessagePop />
    </>
  )
}
