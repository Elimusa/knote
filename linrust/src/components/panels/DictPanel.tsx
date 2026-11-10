import { createSignal, For, Show, onMount } from 'solid-js'
import { api, unwrap, toast, openTab, system } from '../../store'
import { Settings, ChevronRight, Type, Plus, X } from '../../icon'
import { t, errText } from '../../i18n'

const DICT_WORD_MAX = 20

export default function DictPanel() {
  const [words, setWords] = createSignal<string[]>([])
  const [draft, setDraft] = createSignal('')
  const ro = (): boolean => system()?.readonly === true

  onMount(() => {
    void (async () => {
      try {
        const r = await unwrap(api().searchDictGet())
        setWords(r.words)
      } catch (e) {
        toast(errText(e), true)
      }
    })()
  })

  async function save(next: string[]): Promise<void> {
    try {
      const r = await unwrap(api().searchDictSave(next))
      setWords(r.words)
    } catch (e) {
      toast(errText(e), true)
    }
  }

  function add(): void {
    const parts = draft().split(/[\s,，、;；\n]+/).map((s) => s.trim()).filter(Boolean)
    if (parts.length === 0) return
    setDraft('')
    void save([...new Set([...words(), ...parts])])
  }

  function remove(w: string): void {
    void save(words().filter((x) => x !== w))
  }

  return (
    <div class="page">
      <div class="crumb">
        <button class="crumb-link" onClick={() => openTab({ kind: 'settings', titleKey: 'nav.settings' })}>
          <Settings /> {t('nav.settings')}
        </button>
        <span class="crumb-sep"><ChevronRight /></span>
        <span class="crumb-cur">{t('nav.dict')}</span>
      </div>

      <div class="panel-head">
        <h2><Type /> {t('nav.dict')}</h2>
        <div class="desc">{t('dict.countDesc', { n: words().length })}</div>
      </div>

      <div class="sec-card">
        <div class="sc-h"><Plus /> {t('dict.addTitle')}</div>
        <div class="frow">
          <div class="inrow">
            <input
              value={draft()}
              placeholder={t('dict.placeholder')}
              disabled={ro()}
              onInput={(e) => setDraft(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  add()
                }
              }}
            />
            <button class="btn" disabled={ro() || !draft().trim()} onClick={add}>
              <Plus /> {t('dict.add')}
            </button>
          </div>
          <div class="hint">{t('dict.wordHint', { n: DICT_WORD_MAX })}</div>
        </div>

        <Show
          when={words().length > 0}
          fallback={<div class="empty sm"><div class="ic"><Type /></div><div innerHTML={t('dict.empty')} /></div>}
        >
          <div class="dict-tags big" style={{ 'margin-top': '16px' }}>
            <For each={words()}>
              {(w) => (
                <span class="dict-tag">
                  {w}
                  <Show when={!ro()}>
                    <button class="rm" title={t('dict.remove')} onClick={() => remove(w)}>
                      <X />
                    </button>
                  </Show>
                </span>
              )}
            </For>
          </div>
        </Show>
      </div>
    </div>
  )
}
