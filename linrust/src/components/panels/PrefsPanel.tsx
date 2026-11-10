import { For, Show } from 'solid-js'
import type { CustomTheme, ThemeSeed } from '../../preload/types'
import {
  profile,
  saveProfilePatch,
  toast
} from '../../store'
import { daucusForm, daucusConfirm } from '../../daucus'
import { t } from '../../i18n'
import { Palette } from '../../icon'
import {
  THEMES,
  SEED_PICKER_FIELDS,
  swatchOf,
  deriveMap,
  presetSeeds,
  activeSeeds,
  activeName,
  isCustomTheme,
  newThemeId,
  applyTheme,
  toHex
} from '../../theme'

export default function PrefsPanel() {
  const p = () => profile()
  const themeId = () => p()?.theme ?? 'dark'
  const customs = () => p()?.customThemes ?? []
  const custom = () => isCustomTheme(themeId(), customs())
  const seeds = (): ThemeSeed => activeSeeds(themeId(), customs())

  function persist(patch: Partial<NonNullable<ReturnType<typeof p>>>): void {
    void (async () => {
      const next = await saveProfilePatch(patch)
      if (next) applyTheme(next.theme, next.customThemes)
    })()
  }

  function pick(id: string): void {
    persist({ theme: id })
  }

  function createNew(): void {
    void (async () => {
      const r = await daucusForm({
        title: t('prefs.newThemeTitle'),
        message: t('prefs.newThemeMsg'),
        fields: [{ name: 'name', label: t('prefs.themeName'), value: t('prefs.themeNameDefault'), required: true, placeholder: t('prefs.themeNamePlaceholder') }],
        okText: t('prefs.create')
      })
      if (!r) return
      const id = newThemeId(customs())
      const th: CustomTheme = { id, name: r.name || t('prefs.unnamed'), seeds: activeSeeds(themeId(), customs()) }
      persist({ customThemes: customs().concat([th]), theme: id })
      toast(t('prefs.created', { name: th.name }))
    })()
  }

  function del(id: string): void {
    void (async () => {
      const name = customs().find((x) => x.id === id)?.name ?? t('prefs.thatTheme')
      const ok = await daucusConfirm({
        title: t('prefs.removeTitle'),
        message: t('prefs.removeMsg', { name }),
        okText: t('common.delete'),
        kind: 'danger'
      })
      if (!ok) return
      const rest = customs().filter((x) => x.id !== id)
      persist({ customThemes: rest, theme: themeId() === id ? 'dark' : themeId() })
      toast(t('prefs.removed'))
    })()
  }

  function setSeed(key: keyof ThemeSeed, val: string): void {
    const cur = customs().find((x) => x.id === themeId())
    if (!cur) {
      toast(t('prefs.needCustom'), true)
      return
    }
    const nextSeeds: ThemeSeed = { ...cur.seeds, [key]: val }
    const nextList = customs().map((x) => (x.id === cur.id ? { ...x, seeds: nextSeeds } : x))
    persist({ customThemes: nextList })
  }

  return (
    <div class="page">
      <div class="panel-head">
        <h2><Palette /> {t('prefs.title')}</h2>
        <div class="desc">{t('prefs.currentTheme', { name: activeName(themeId(), customs()) })}</div>
      </div>

      <div class="fsec">{t('prefs.theme')}</div>
      <div class="themes">
        <For each={THEMES}>
          {(th) => (
            <div
              class={'theme-card' + (themeId() === th.id ? ' sel' : '')}
              title={t(th.nameKey)}
              onClick={() => pick(th.id)}
            >
              <div class="sw">
                <For each={swatchOf(th.seeds)}>{(c) => <i style={{ background: c }} />}</For>
              </div>
              <div class="nm">{t(th.nameKey)}</div>
            </div>
          )}
        </For>
        <For each={customs()}>
          {(th) => {
            const m = deriveMap(Object.assign(presetSeeds('dark'), th.seeds))
            return (
              <div
                class={'theme-card' + (themeId() === th.id ? ' sel' : '')}
                title={th.name}
                onClick={() => pick(th.id)}
              >
                <div class="sw">
                  <i style={{ background: m['--bg'] }} />
                  <i style={{ background: m['--bg-elev-2'] }} />
                  <i style={{ background: m['--accent'] }} />
                </div>
                <div class="nm">
                  {th.name}
                  <Show when={themeId() === th.id}>
                    <span
                      class="rm"
                      title={t('prefs.removeThis')}
                      onClick={(e) => {
                        e.stopPropagation()
                        del(th.id)
                      }}
                    >
                      ×
                    </span>
                  </Show>
                </div>
              </div>
            )
          }}
        </For>
        <div class="theme-card add" title={t('prefs.newThemeTitle')} onClick={createNew}>
          <div class="sw plus">＋</div>
          <div class="nm">{t('prefs.custom')}</div>
        </div>
      </div>

      <div class="fsec">{t('prefs.coreColors')}{custom() ? '' : t('prefs.coreColorsLocked')}</div>
      <div class={'color-rows' + (custom() ? '' : ' locked')}>
        <For each={SEED_PICKER_FIELDS}>
          {([k, labelKey]) => (
            <div class="color-row">
              <label>{t(labelKey)}</label>
              <input
                type="color"
                disabled={!custom()}
                value={toHex(seeds()[k])}
                onChange={(e) => setSeed(k, e.currentTarget.value)}
              />
            </div>
          )}
        </For>
      </div>
    </div>
  )
}
