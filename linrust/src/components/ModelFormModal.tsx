import { createSignal, onMount, onCleanup, Show } from 'solid-js'
import type { LlmProtocol } from '../preload/types'
import { api, unwrap, toast, refreshModels, setModelFormOpen, editingModelId } from '../store'
import { t, errText } from '../i18n'

export default function ModelFormModal() {
  const editingId = () => editingModelId()

  const [name, setName] = createSignal('')
  const [key, setKey] = createSignal('')
  const [url, setUrl] = createSignal('')
  const [modelId, setModelId] = createSignal('')
  const [protocol, setProtocol] = createSignal<LlmProtocol>('chat')
  const [vision, setVision] = createSignal(false)

  onMount(() => {
    const id = editingId()
    if (id == null) return
    void (async () => {
      try {
        const m = await unwrap(api().modelGet(id))
        setName(m.name)
        setKey(m.key)
        setUrl(m.url)
        setModelId(m.model)
        setProtocol(m.protocol)
        setVision(m.vision)
      } catch (e) {
        toast(errText(e), true)
      }
    })()
  })

  function close(): void {
    setModelFormOpen(false)
  }

  onMount(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKey)
    onCleanup(() => document.removeEventListener('keydown', onKey))
  })

  async function save(): Promise<void> {
    if (!name().trim() || !url().trim() || !key().trim() || !modelId().trim()) {
      toast(t('modelform.fillRequired'), true)
      return
    }
    try {
      const id = editingId()
      await unwrap(
        api().modelSave({
          id: id ?? undefined,
          name: name().trim(),
          url: url().trim(),
          key: key().trim(),
          model: modelId().trim(),
          protocol: protocol(),
          vision: vision()
        })
      )
      await refreshModels()
      close()
      toast(id != null ? t('modelform.saved') : t('modelform.added'))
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
          <h2>
            <Show when={editingId() != null} fallback={t('modelform.addTitle')}>
              {t('modelform.editTitle')}
            </Show>
          </h2>
          <div class="cl" onClick={close}>
            ×
          </div>
        </div>
        <div class="modal-b">
          <div class="frow">
            <label>
              {t('modelform.name')} <span class="req">*</span>
            </label>
            <input value={name()} placeholder={t('modelform.namePlaceholder')} onInput={(e) => setName(e.currentTarget.value)} />
          </div>
          <div class="frow">
            <label>
              {t('modelform.apiKey')} <span class="req">*</span>
            </label>
            <input
              type="password"
              value={key()}
              placeholder="sk-…"
              onInput={(e) => setKey(e.currentTarget.value)}
            />
          </div>
          <div class="frow">
            <label>
              {t('modelform.baseUrl')} <span class="req">*</span>
            </label>
            <input
              value={url()}
              placeholder="https://api.deepseek.com"
              onInput={(e) => setUrl(e.currentTarget.value)}
            />
            <div class="hint">
              <Show when={protocol() === 'responses'} fallback={t('modelform.chatHint')}>
                {t('modelform.responsesHint')}
              </Show>
            </div>
          </div>
          <div class="frow">
            <label>
              {t('modelform.protocol')} <span class="req">*</span>
            </label>
            <select
              value={protocol()}
              onChange={(e) => setProtocol(e.currentTarget.value === 'responses' ? 'responses' : 'chat')}
            >
              <option value="chat">{t('modelform.protocolChat')}</option>
              <option value="responses">{t('modelform.protocolResponses')}</option>
            </select>
            <div class="hint">{t('modelform.protocolHint')}</div>
          </div>
          <div class="frow">
            <label>
              {t('modelform.model')} <span class="req">*</span>
            </label>
            <input
              value={modelId()}
              placeholder={t('modelform.modelPlaceholder')}
              onInput={(e) => setModelId(e.currentTarget.value)}
            />
          </div>
          <div class="frow">
            <label class="chk">
              <input
                type="checkbox"
                checked={vision()}
                onChange={(e) => setVision(e.currentTarget.checked)}
              />
              {t('modelform.vision')}
            </label>
            <div class="hint">{t('modelform.visionHint')}</div>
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
