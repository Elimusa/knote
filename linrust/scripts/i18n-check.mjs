import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'i18n')
const files = ['zh-CN', 'en', 'fr', 'ru']

const keysOf = (name) => {
  const text = readFileSync(join(root, `${name}.ts`), 'utf8')
  const keys = new Set()
  for (const m of text.matchAll(/'((?:[^'\\]|\\.)+)'\s*:/g)) {
    keys.add(m[1].replaceAll("\\'", "'"))
  }
  return keys
}

const base = keysOf(files[0])
let bad = 0
for (const name of files.slice(1)) {
  const keys = keysOf(name)
  const missing = [...base].filter((k) => !keys.has(k))
  const extra = [...keys].filter((k) => !base.has(k))
  if (missing.length || extra.length) {
    bad = 1
    console.error(`✗ ${name}.ts 与 zh-CN.ts 键位不一致`)
    for (const k of missing) console.error(`  缺失: ${k}`)
    for (const k of extra) console.error(`  多出: ${k}`)
  } else {
    console.log(`✓ ${name}.ts 键位一致（${keys.size} 键）`)
  }
}
if (bad) process.exit(1)
console.log(`i18n parity ok: ${base.size} keys × ${files.length} langs`)
