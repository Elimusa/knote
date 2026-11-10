import { createSignal, For, Show, onMount, onCleanup } from 'solid-js'
import DaucusModal from './DaucusModal'
import DaucusText from './DaucusText'
import { t } from '../i18n'
import type { DaucusFormOptions, DaucusField } from './types'

export interface DaucusFormModalProps {
  options: DaucusFormOptions
  onSubmit: (values: Record<string, string>) => void
  onCancel: () => void
}

export default function DaucusFormModal(props: DaucusFormModalProps) {
  const fields = (): DaucusField[] => props.options.fields
  const [values, setValues] = createSignal<Record<string, string>>(
    Object.fromEntries(fields().map((f) => [f.name, f.value ?? '']))
  )
  const [invalid, setInvalid] = createSignal<Set<string>>(new Set())

  function setValue(name: string, v: string): void {
    setValues((prev) => ({ ...prev, [name]: v }))
    if (invalid().has(name)) setInvalid((prev) => new Set([...prev].filter((n) => n !== name)))
  }

  function submit(): void {
    const cur = values()
    const missing = fields()
      .filter((f) => f.required && !(cur[f.name] ?? '').trim())
      .map((f) => f.name)
    if (missing.length > 0) {
      setInvalid(new Set(missing))
      const el = document.querySelector<HTMLElement>(`[data-daucus-field="${missing[0]}"]`)
      el?.focus()
      return
    }
    const out: Record<string, string> = {}
    for (const f of fields()) out[f.name] = (cur[f.name] ?? '').trim()
    props.onSubmit(out)
  }

  onMount(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Enter' || e.isComposing) return
      const t = e.target as HTMLElement | null
      if (t instanceof HTMLTextAreaElement) {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault()
          submit()
        }
        return
      }
      e.preventDefault()
      submit()
    }
    document.addEventListener('keydown', onKey)
    onCleanup(() => document.removeEventListener('keydown', onKey))
  })

  return (
    <DaucusModal
      title={props.options.title}
      kind={props.options.kind}
      width={460}
      onClose={props.onCancel}
      footer={
        <>
          <button class="btn" onClick={props.onCancel}>
            {props.options.cancelText ?? t('daucus.cancel')}
          </button>
          <button class={'btn primary' + (props.options.kind === 'danger' ? ' danger-fill' : '')} onClick={submit}>
            {props.options.okText ?? t('daucus.ok')}
          </button>
        </>
      }
    >
      <Show when={props.options.message != null && props.options.message !== ''}>
        <DaucusText class="daucus-text daucus-form-msg" text={props.options.message ?? ''} />
      </Show>

      <For each={fields()}>
        {(f) => (
          <div class="frow">
            <label>
              {f.label}
              <Show when={f.required}>
                {' '}
                <span class="req">*</span>
              </Show>
            </label>
            <Show
              when={f.multiline}
              fallback={
                <input
                  data-daucus-field={f.name}
                  type={f.type ?? 'text'}
                  value={values()[f.name] ?? ''}
                  placeholder={f.placeholder ?? ''}
                  class={invalid().has(f.name) ? 'invalid' : undefined}
                  onInput={(e) => setValue(f.name, e.currentTarget.value)}
                />
              }
            >
              <textarea
                data-daucus-field={f.name}
                rows={5}
                value={values()[f.name] ?? ''}
                placeholder={f.placeholder ?? ''}
                class={invalid().has(f.name) ? 'invalid' : undefined}
                onInput={(e) => setValue(f.name, e.currentTarget.value)}
              />
            </Show>
            <Show when={invalid().has(f.name)}>
              <div class="daucus-err">{t('daucus.fieldRequired', { label: f.label })}</div>
            </Show>
            <Show when={f.hint != null && f.hint !== '' && !invalid().has(f.name)}>
              <div class="hint">{f.hint}</div>
            </Show>
          </div>
        )}
      </For>
    </DaucusModal>
  )
}
