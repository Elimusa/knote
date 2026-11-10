import CodeBlock from '@tiptap/extension-code-block'
import type { NodeViewRendererProps } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { renderMermaidInto } from './mermaid'

const MERMAID = 'mermaid'
const DEBOUNCE_MS = 400

export const MermaidCodeBlock = CodeBlock.extend({
  addNodeView() {
    return (props: NodeViewRendererProps) => {
      const pre = document.createElement('pre')
      const code = document.createElement('code')
      const lang0 = props.node.attrs.language as string | null
      if (lang0) code.className = `language-${lang0}`
      pre.appendChild(code)

      const dom = document.createElement('div')
      dom.className = 'md-codeblock'
      dom.appendChild(pre)

      const chart = document.createElement('div')
      chart.className = 'md-mermaid'
      chart.style.display = lang0 === MERMAID ? '' : 'none'
      dom.appendChild(chart)

      let timer: ReturnType<typeof setTimeout> | null = null
      let lastSrc: string | null = null
      let disposed = false
      let currentLang: string | null = lang0
      let currentNode: PMNode = props.node

      function syncVisibility(): void {
        const rendered = chart.querySelector('svg') != null
        dom.classList.toggle('chart-only', !props.editor.isEditable && currentLang === MERMAID)
        dom.classList.toggle('has-chart', rendered)
      }

      async function paint(): Promise<void> {
        if (disposed) return
        const src = currentNode.textContent
        if (src === lastSrc) return
        lastSrc = src
        await renderMermaidInto(chart, src)
        syncVisibility()
      }

      function schedule(): void {
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => {
          timer = null
          void paint()
        }, DEBOUNCE_MS)
      }

      function applyLang(lang: string | null): void {
        currentLang = lang
        code.className = lang ? `language-${lang}` : ''
        const isMermaid = lang === MERMAID
        chart.style.display = isMermaid ? '' : 'none'
        if (isMermaid) {
          lastSrc = null
          schedule()
        }
        syncVisibility()
      }

      if (lang0 === MERMAID) void paint()

      return {
        dom,
        contentDOM: code,
        update: (updatedNode: PMNode) => {
          if (updatedNode.type.name !== props.node.type.name) return false
          currentNode = updatedNode
          const lang = (updatedNode.attrs.language as string | null) ?? null
          if (lang !== currentLang) applyLang(lang)
          else if (lang === MERMAID) schedule()
          return true
        },
        destroy: () => {
          disposed = true
          if (timer) clearTimeout(timer)
          chart.innerHTML = ''
        }
      }
    }
  }
})
