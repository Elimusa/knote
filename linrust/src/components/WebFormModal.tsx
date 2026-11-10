import { createSignal, onMount, onCleanup, Show, For } from 'solid-js'
import type { WebProviderId } from '../preload/types'
import { api, unwrap, toast, refreshWeb, webFormOpen, setWebFormOpen, setEditingWebId, editingWebId, webConfig } from '../store'
import { t, errText } from '../i18n'

const OPT_KEYS: Record<string, string> = {
  tavily: 'webform.optTavily',
  brave: 'webform.optBrave',
  bocha: 'webform.optBocha',
  zhipu: 'webform.optZhipu',
}
export default function WebFormModal() {
  const [providers, setProviders] = createSignal<Array<{ id: WebProviderId; label: string; needsKey: boolean }>>([])
  const [provider, setProvider] = createSignal<WebProviderId | ''>('')
  const [key, setKey] = createSignal('')
  const [endpoint, setEndpoint] = createSignal('')

  const editingId = () => editingWebId()

  onMount(() => {
    void (async () => {
      try {
        const r = await unwrap(api().webProviders())
        setProviders(r.providers)
        const id = editingId()
        if (id != null) {
          if (!webConfig()) await refreshWeb()
          const e = webConfig()?.items.find((x) => x.id === id)
          if (e) {
            setProvider(e.provider)
            setKey(e.key)
            setEndpoint(e.endpoint)
          }
        }
      } catch (e) {
        toast(errText(e), true)
      }
    })()
  })

  function close(): void {
    setWebFormOpen(false)
    setEditingWebId(null)
  }

  onMount(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKey)
    onCleanup(() => document.removeEventListener('keydown', onKey))
  })

  const needsKey = (): boolean => providers().find((p) => p.id === provider())?.needsKey ?? false

  async function save(): Promise<void> {
    if (!provider()) {
      toast(t('webform.pickProvider'), true)
      return
    }
    if (needsKey() && !key().trim()) {
      toast(t('webform.keyRequired'), true)
      return
    }
    try {
      const id = editingId()
      await unwrap(
        api().webEntrySave({
          id: id ?? undefined,
          provider: provider() as WebProviderId,
          key: key().trim(),
          endpoint: endpoint().trim(),
          enabled: true
        })
      )
      await refreshWeb()
      close()
      toast(id != null ? t('webform.saved') : t('webform.added'))
    } catch (e) {
      toast(errText(e), true)
    }
  }

  return (
    <div
      class="mask open"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div class="modal">
        <div class="modal-h">
          <h2>{t(editingId() != null ? 'webform.titleEdit' : 'webform.titleAdd')}</h2>
          <div class="cl" onClick={close}>
            ×
          </div>
        </div>
        <div class="modal-b">
          <div class="frow">
            <label>
              {t('webform.provider')} <span class="req">*</span>
            </label>
            <select value={provider()} onChange={(e) => setProvider(e.currentTarget.value as WebProviderId)}>
              <option value="">{t('webform.providerPlaceholder')}</option>
              <For each={providers()}>
                {(p) => {
                  const k: string | undefined = OPT_KEYS[p.id]
                  return <option value={p.id}>{k ? t(k) : p.label}</option>
                }}
              </For>
            </select>
          </div>

          <Show when={needsKey()}>
            <div class="frow">
              <label>
                {t('webform.key')} <span class="req">*</span>
              </label>
              <input type="password" value={key()} placeholder={t('webform.keyPlaceholder')} onInput={(e) => setKey(e.currentTarget.value)} />
            </div>
          </Show>

          <div class="frow">
            <label>{t('webform.endpoint')}</label>
            <input type="text" value={endpoint()} placeholder={t('webform.endpointPlaceholder')} onInput={(e) => setEndpoint(e.currentTarget.value)} />
            <div class="hint">{t('webform.endpointHint')}</div>
          </div>
        </div>
        <div class="modal-f">
          <button class="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button class="btn primary" onClick={() => void save()}>
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
