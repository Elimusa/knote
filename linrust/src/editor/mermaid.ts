import { lum } from '../theme'
import { t } from '../i18n'

let mermaidPromise: Promise<MermaidAPI> | null = null
let seq = 0

interface MermaidAPI {
  initialize: (config: Record<string, unknown>) => void
  parse: (text: string, options?: { suppressErrors?: boolean }) => Promise<unknown>
  render: (id: string, text: string) => Promise<{ svg: string }>
}

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

function isDark(): boolean {
  const bg = token('--bg')
  return lum(bg) < 128
}

function themeVariables(): Record<string, string> {
  return {
    background: token('--bg-elev'),
    primaryColor: token('--accent-soft') || token('--bg-elev-2'),
    primaryTextColor: token('--text'),
    primaryBorderColor: token('--accent-border') || token('--border'),
    lineColor: token('--text-muted'),
    secondaryColor: token('--bg-elev-2'),
    tertiaryColor: token('--bg'),
    fontFamily: token('--font'),
    fontSize: '14px',
    edgeLabelBackground: token('--bg-elev')
  }
}

let appliedKey = ''

export function ensureMermaid(): Promise<MermaidAPI> {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((m) => {
      const mm = (m.default ?? m) as unknown as MermaidAPI
      const key = JSON.stringify({ dark: isDark(), vars: themeVariables() })
      mm.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: isDark() ? 'dark' : 'default',
        themeVariables: themeVariables()
      })
      appliedKey = key
      return mm
    })
  }
  return mermaidPromise
}

async function syncTheme(mm: MermaidAPI): Promise<void> {
  const key = JSON.stringify({ dark: isDark(), vars: themeVariables() })
  if (key === appliedKey) return
  mm.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: isDark() ? 'dark' : 'default',
    themeVariables: themeVariables()
  })
  appliedKey = key
}

function showError(el: HTMLElement, msg: string): void {
  let err = el.querySelector<HTMLElement>('.md-mermaid-err')
  if (!msg) {
    err?.remove()
    return
  }
  if (!err) {
    err = document.createElement('div')
    err.className = 'md-mermaid-err'
    el.appendChild(err)
  }
  err.textContent = msg
}

export async function renderMermaidInto(el: HTMLElement, src: string): Promise<void> {
  const text = src.trim()
  if (!text) {
    showError(el, '')
    return
  }
  try {
    const mm = await ensureMermaid()
    await syncTheme(mm)
    const parsed = await mm.parse(text, { suppressErrors: true })
    if (parsed === false) {
      showError(el, t('editor.mermaid.err', { msg: 'syntax' }))
      return
    }
    seq += 1
    const { svg } = await mm.render(`knote-mm-${seq}`, text)
    el.querySelector('svg')?.remove()
    showError(el, '')
    el.insertAdjacentHTML('afterbegin', svg)
  } catch (e) {
    showError(el, t('editor.mermaid.err', { msg: e instanceof Error ? e.message : String(e) }))
  }
}
