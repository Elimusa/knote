export function mdToText(md: string, max = 200): string {
  if (!md) return ''
  let s = md.replace(/\r\n?/g, '\n')

  s = stripFencedCode(s)

  const escapes: string[] = []
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, (_m, ch: string) => {
    escapes.push(ch)
    return `\u0000${escapes.length - 1}\u0000`
  })

  s = s.replace(/<!--[\s\S]*?-->/g, ' ')

  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  s = s.replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
  s = s.replace(/<(?:https?|mailto):[^>]+>/gi, ' ')
  s = s.replace(/^[ \t]*(?:https?:\/\/|mailto:)\S+[ \t]*$/gim, ' ')

  s = s.replace(/^[ \t]*\|?[\s:|-]*\|[\s:|-]*$/gm, ' ')
  s = s.replace(/^[ \t]*\|(.+)\|[ \t]*$/gm, (_m, inner: string) => inner.replace(/\|/g, ' '))

  s = s.replace(/^[ \t]{0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$/gm, ' ')

  s = s.replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
  s = s.replace(/^[ \t]{0,3}>[ \t]?/gm, '')
  s = s.replace(/^[ \t]*[-*+][ \t]+\[[ xX]\][ \t]+/gm, '')
  s = s.replace(/^[ \t]*[-*+][ \t]+/gm, '')
  s = s.replace(/^[ \t]*\d+[.)][ \t]+/gm, '')

  s = s.replace(/(\*\*\*|___)(.+?)\1/g, '$2')
  s = s.replace(/(\*\*|__)(.+?)\1/g, '$2')
  s = s.replace(/(\*|_)(.+?)\1/g, '$2')
  s = s.replace(/~~(.+?)~~/g, '$1')
  s = s.replace(/==(.+?)==/g, '$1')
  s = s.replace(/`([^`]*)`/g, '$1')

  s = s.replace(/^[ \t]*\[\^[^\]]+\]:.*$/gm, ' ')
  s = s.replace(/\[\^[^\]]+\]/g, '')

  s = s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => escapes[Number(i)] ?? '')

  s = s.replace(/\s+/g, ' ').trim()
  return s.length > max ? s.slice(0, max) + '…' : s
}

function stripFencedCode(src: string): string {
  const lines = src.split('\n')
  const out: string[] = []
  let fence: string | null = null
  for (const line of lines) {
    const m = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)
    if (fence === null) {
      if (m) {
        fence = m[1] as string
        continue
      }
      out.push(line)
    } else if (m && (m[1] as string).charAt(0) === fence.charAt(0) && (m[1] as string).length >= fence.length) {
      fence = null
      continue
    }
  }
  return out.join('\n')
}

export function stripHardBreakSpaces(md: string): string {
  if (!md) return md
  const lines = md.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let fence: string | null = null
  for (const line of lines) {
    const m = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)
    if (fence === null) {
      if (m) {
        fence = m[1] as string
        out.push(line)
        continue
      }
      out.push(line.replace(/[ \t]{2,}$/, ''))
    } else {
      out.push(line)
      if (m && (m[1] as string).charAt(0) === fence.charAt(0) && (m[1] as string).length >= fence.length) {
        fence = null
      }
    }
  }
  return out.join('\n')
}
