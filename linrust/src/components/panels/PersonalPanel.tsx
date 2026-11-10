import { createSignal, Show } from 'solid-js'
import { profile, saveProfilePatch, toast } from '../../store'
import { t } from '../../i18n'
import { User, Camera, Trash } from '../../icon'
import AvatarCropper from '../AvatarCropper'

export default function PersonalPanel() {
  const [name, setName] = createSignal(profile()?.name ?? '')
  const [lang, setLang] = createSignal(profile()?.lang ?? 'zh-CN')
  let fileInput: HTMLInputElement | undefined

  const avatar = (): string | null => profile()?.avatar ?? null
  const previewStyle = (): Record<string, string> | undefined => {
    const a = avatar()
    return a ? { 'background-image': 'url(' + a + ')' } : undefined
  }
  const previewChar = (): string => {
    const n = name().trim() || profile()?.name?.trim() || ''
    return n ? n.charAt(0).toUpperCase() : 'U'
  }

  const [cropSrc, setCropSrc] = createSignal<string | null>(null)

  function pick(): void {
    fileInput?.click()
  }

  function onFile(f: File | undefined): void {
    if (!f) return
    const r = new FileReader()
    r.onload = () => setCropSrc(String(r.result))
    r.readAsDataURL(f)
  }

  function closeCrop(): void {
    setCropSrc(null)
  }

  async function onCropConfirm(dataUrl: string): Promise<void> {
    closeCrop()
    await saveProfilePatch({ avatar: dataUrl })
    toast(t('personal.avatarSetOk'))
  }

  async function clear(): Promise<void> {
    await saveProfilePatch({ avatar: null })
    toast(t('personal.avatarCleared'))
  }

  async function save(): Promise<void> {
    await saveProfilePatch({ name: name().trim(), lang: lang() })
    toast(t('personal.saved'))
  }

  return (
    <div class="page">
      <div class="panel-head">
        <h2><User /> {t('personal.head')}</h2>
        <div class="desc">{t('personal.headHint')}</div>
      </div>

      <div class="frow">
        <label>{t('personal.nickname')}</label>
        <input value={name()} placeholder={t('personal.nicknamePlaceholder')} onInput={(e) => setName(e.currentTarget.value)} />
      </div>

      <div class="fsec">{t('personal.avatar')}</div>
      <div class="avatar-edit">
        <div class="avatar-big" style={previewStyle()} title={t('personal.avatarPick')} onClick={pick}>
          <Show when={!avatar()}>{previewChar()}</Show>
          <span class="cam"><Camera /></span>
        </div>
        <div class="avatar-side">
          <div class="avatar-btns">
            <button class="btn sm" onClick={pick}>
              {t('personal.avatarPick')}
            </button>
            <Show when={avatar()}>
              <button class="btn sm danger" title={t('personal.avatarClear')} onClick={() => void clear()}>
                <Trash /> {t('personal.avatarClear')}
              </button>
            </Show>
          </div>
          <div class="hint">{t('personal.avatarHint')}</div>
        </div>
      </div>
      <input
        type="file"
        accept="image/*"
        hidden
        ref={fileInput}
        onChange={(e) => {
          onFile(e.currentTarget.files?.[0])
          e.currentTarget.value = ''
        }}
      />
      <Show when={cropSrc()}>
        {(src) => <AvatarCropper src={src()} onCancel={closeCrop} onConfirm={(d) => void onCropConfirm(d)} />}
      </Show>

      <div class="fsec">{t('personal.lang')}</div>
      <div class="frow">
        <select value={lang()} onChange={(e) => setLang(e.currentTarget.value)}>
          <option value="zh-CN">{t('personal.langZhCN')}</option>
          <option value="en">{t('personal.langEn')}</option>
          <option value="fr">{t('personal.langFr')}</option>
          <option value="ru">{t('personal.langRu')}</option>
        </select>
      </div>

      <div style={{ 'margin-top': '18px' }}>
        <button class="btn primary" onClick={() => void save()}>
          {t('common.save')}
        </button>
      </div>
    </div>
  )
}
