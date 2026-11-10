import { createSignal, For, Show } from 'solid-js'
import type { Attachment } from '../preload/types'
import { models, currentModelId, api, unwrap, toast, sendAndOpen, stopChat, streamingMsgId, refreshModels } from '../store'
import { t, errText } from '../i18n'
import { Paperclip, Image, X, Square } from '../icon'

function fmtSize(n: number): string {
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
  return (n / 1024 / 1024).toFixed(1) + ' MB'
}

export default function Composer() {
  const [text, setText] = createSignal('')
  const [pending, setPending] = createSignal<Attachment[]>([])
  let fileInput: HTMLInputElement | undefined
  let imageInput: HTMLInputElement | undefined
  let box: HTMLTextAreaElement | undefined

  const canSend = (): boolean => text().trim().length > 0 || pending().length > 0

  async function addFiles(files: FileList | null, isImage: boolean): Promise<void> {
    if (!files) return
    const items: Attachment[] = []
    for (const f of Array.from(files)) {
      const item: Attachment = {
        name: f.name,
        size: f.size,
        kind: isImage || /^image\//.test(f.type) ? 'image' : 'file'
      }
      items.push(item)
      if (item.kind === 'image' && f.size < 3 * 1024 * 1024) {
        const r = new FileReader()
        r.onload = () => {
          item.dataUrl = String(r.result)
          setPending((p) => [...p])
        }
        r.readAsDataURL(f)
      }
    }
    setPending((p) => [...p, ...items])
  }

  async function doSend(): Promise<void> {
    if (!canSend() || streamingMsgId() != null) return
    const msg = text()
    const atts = pending()
    setText('')
    setPending([])
    if (box) box.style.height = ''
    try {
      await sendAndOpen(msg, atts.length ? atts : null)
    } catch (e) {
      toast(errText(e), true)
    }
  }

  return (
    <div class="chat-input">
      <div class="ci-row">
        <button class="ci-attach" title={t('composer.addFile')} onClick={() => fileInput?.click()}>
          <Paperclip /> {t('composer.file')}
        </button>
        <button class="ci-attach" title={t('composer.addImage')} onClick={() => imageInput?.click()}>
          <Image /> {t('composer.image')}
        </button>
        <div class="ci-files">
          <For each={pending()}>
            {(f, i) => (
              <span class="ci-file">
                <Show
                  when={f.dataUrl}
                  fallback={
                    <span class="ci-fic">
                      <Show when={f.kind === 'image'} fallback={<Paperclip />}>
                        <Image />
                      </Show>
                    </span>
                  }
                >
                  <img src={f.dataUrl} alt="" />
                </Show>
                <span style={{ overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                  {f.name}
                </span>
                <span class="sz">{fmtSize(f.size)}</span>
                <span
                  class="rm"
                  title={t('composer.remove')}
                  onClick={() => setPending((p) => p.filter((_, j) => j !== i()))}
                >
                  <X />
                </span>
              </span>
            )}
          </For>
        </div>
        <input
          type="file"
          multiple
          hidden
          ref={fileInput}
          onChange={(e) => {
            void addFiles(e.currentTarget.files, false)
            e.currentTarget.value = ''
          }}
        />
        <input
          type="file"
          accept="image/*"
          multiple
          hidden
          ref={imageInput}
          onChange={(e) => {
            void addFiles(e.currentTarget.files, true)
            e.currentTarget.value = ''
          }}
        />
      </div>

      <textarea
        ref={box}
        placeholder={t('chat.placeholder')}
        value={text()}
        onInput={(e) => setText(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            void doSend()
          }
        }}
      />

      <div class="ci-row ci-row3">
        <select
          class="ci-model"
          title={t('composer.currentModel')}
          disabled={models().length === 0}
          value={String(currentModelId() ?? '')}
          onChange={async (e) => {
            const v = Number(e.currentTarget.value)
            if (!v) return
            try {
              await unwrap(api().modelSetCurrent(v))
              await refreshModels()
              const m = models().find((x) => x.id === v)
              if (m) toast(t('composer.switched', { name: m.name }))
            } catch (err) {
              toast(err instanceof Error ? err.message : String(err), true)
            }
          }}
        >
          <Show
            when={models().length > 0}
            fallback={<option value="">{t('composer.noModel')}</option>}
          >
            <For each={models()}>{(m) => <option value={String(m.id)}>{m.name}</option>}</For>
          </Show>
        </select>
        <Show
          when={streamingMsgId() != null}
          fallback={
            <button id="sendBtn" disabled={!canSend()} onClick={() => void doSend()}>
              {t('chat.send')}
            </button>
          }
        >
          <button id="stopBtn" class="stop" title={t('composer.stopTip')} onClick={() => void stopChat()}>
            <Square /> {t('chat.stop')}
          </button>
        </Show>
      </div>
    </div>
  )
}
