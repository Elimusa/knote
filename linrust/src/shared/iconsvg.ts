const SHAPES = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  warn:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/>' +
    '<path d="M12 9v4"/><path d="M12 17h.01"/>',
  err: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
  stop: '<rect width="18" height="18" x="3" y="3" rx="2"/>'
} as const

export type InlineIconName = keyof typeof SHAPES

export function inlineIcon(name: InlineIconName, size = 12): string {
  return (
    `<svg class="act-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" ` +
    `stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" ` +
    `aria-hidden="true" style="vertical-align:-0.125em">${SHAPES[name]}</svg>`
  )
}
