import { createSignal, For, Show, onCleanup, createMemo } from 'solid-js'
import type { SearchHit } from '../../preload/types'
import {
  api,
  unwrap,
  toast,
  updateActiveTab,
  openTab,
  openScheduleDetail,
  openNoteReader,
  openEssayReader
} from '../../store'
import { Search, Eye, ChevronLeft, ChevronRight, Type } from '../../icon'
import { t, errText } from '../../i18n'

const PAGE_SIZE = 10

const escChar = (c: string): string =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string

function esc(s: string): string {
  return s.replace(/[&<>"']/g, escChar)
}

function hl(text: string, terms: string[]): string {
  const kws = [...new Set(terms.map((term) => term.trim()).filter(Boolean))].sort((a, b) => b.length - a.length)
  if (kws.length === 0) return esc(text)
  const low = text.toLowerCase()
  const spans: Array<[number, number]> = []
  for (const kw of kws) {
    const k = kw.toLowerCase()
    let i = low.indexOf(k)
    while (i >= 0) {
      spans.push([i, i + k.length])
      i = low.indexOf(k, i + k.length)
    }
  }
  if (spans.length === 0) return esc(text)
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1])
  const merged: Array<[number, number]> = []
  for (const [s, e] of spans) {
    const last = merged[merged.length - 1]
    if (last && s <= last[1]) {
      if (e > last[1]) last[1] = e
    } else {
      merged.push([s, e])
    }
  }
  let out = ''
  let cur = 0
  for (const [s, e] of merged) {
    out += esc(text.slice(cur, s)) + '<mark>' + esc(text.slice(s, e)) + '</mark>'
    cur = e
  }
  out += esc(text.slice(cur))
  return out
}

export default function SearchPanel(props: { query: string }) {
  const [q, setQ] = createSignal(props.query)
  const [hits, setHits] = createSignal<SearchHit[]>([])
  const [terms, setTerms] = createSignal<string[]>([])
  const [semantic, setSemantic] = createSignal(false)
  const [searching, setSearching] = createSignal(false)
  const [lastQuery, setLastQuery] = createSignal<string | null>(null)
  const [page, setPage] = createSignal(1)
  let input: HTMLInputElement | undefined
  let alive = true

  onCleanup(() => {
    alive = false
  })

  async function run(): Promise<void> {
    const v = q().trim()
    if (!v || searching()) return
    setSearching(true)
    try {
      const r = await unwrap(api().searchQuery(v))
      if (!alive) return
      setHits(r.hits)
      setTerms(r.terms)
      setSemantic(r.semantic === true)
      setLastQuery(v)
      setPage(1)
      updateActiveTab('tab.search', v, { query: v })
    } catch (e) {
      if (alive) toast(errText(e), true)
    } finally {
      if (alive) setSearching(false)
    }
  }

  const counts = createMemo(() => {
    let notes = 0
    let schedule = 0
    let essays = 0
    for (const h of hits()) {
      if (h.kind === 'notes') notes++
      else if (h.kind === 'schedule') schedule++
      else essays++
    }
    return { notes, schedule, essays }
  })

  const totalPages = createMemo(() => Math.max(1, Math.ceil(hits().length / PAGE_SIZE)))
  const pageHits = createMemo(() => {
    const start = (page() - 1) * PAGE_SIZE
    return hits().slice(start, start + PAGE_SIZE)
  })
  function gotoPage(n: number): void {
    const total = totalPages()
    if (n < 1 || n > total || n === page()) return
    setPage(n)
  }

  function openHit(h: SearchHit): void {
    if (h.kind === 'schedule') openScheduleDetail(h.id)
    else if (h.kind === 'notes') openNoteReader(h.id)
    else openEssayReader(h.id)
  }

  const hitTitle = (kind: SearchHit['kind']): string => (kind === 'schedule' ? t('sch.view') : t('read.open'))

  return (
    <>
      <div class="panel-head ph-row">
        <div>
          <h2><Search /> {t('nav.search')}</h2>
          <div class="desc">{t('search.desc')}</div>
        </div>
        <button class="btn" onClick={() => openTab({ kind: 'dict', titleKey: 'nav.dict' })}>
          <Type /> {t('nav.dict')}
        </button>
      </div>
      <div class="searchbar">
        <input
          ref={input}
          value={q()}
          placeholder={t('search.placeholder')}
          onInput={(e) => setQ(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void run()
            }
          }}
          disabled={searching()}
          autofocus
        />
        <button
          class="btn"
          disabled={searching() || !q().trim()}
          title={searching() ? t('search.searching') : t('search.button')}
          onClick={() => void run()}
        >
          <Search /> {searching() ? t('search.searching') : t('search.button')}
        </button>
      </div>
      <div class="searchstats">
        <Show when={lastQuery() != null}>
          <span class="stats">
            {t('search.stats', {
              n: hits().length,
              notes: counts().notes,
              schedule: counts().schedule,
              essays: counts().essays
            })}
          </span>
        </Show>
        <Show when={semantic()}>
          <span class="stats">{t('search.semanticTag')}</span>
        </Show>
        <Show when={totalPages() > 1}>
          <span class="pager">
            <button
              class="pg"
              disabled={page() <= 1}
              title={t('search.prev')}
              onClick={() => gotoPage(page() - 1)}
            >
              <ChevronLeft />
            </button>
            <span class="pginfo">{t('search.page', { cur: page(), total: totalPages() })}</span>
            <button
              class="pg"
              disabled={page() >= totalPages()}
              title={t('search.next')}
              onClick={() => gotoPage(page() + 1)}
            >
              <ChevronRight />
            </button>
          </span>
        </Show>
      </div>
      <Show
        when={lastQuery()}
        fallback={
          <div class="empty">
            <div class="ic"><Search /></div>{t('search.empty')}
          </div>
        }
      >
        <Show
          when={hits().length > 0}
          fallback={
            <div class="empty">
              <div class="ic"><Search /></div>{t('search.noMatch', { q: lastQuery() ?? '' })}
            </div>
          }
        >
          <For each={pageHits()}>
            {(h) => (
              <div
                class="hit clickable"
                title={hitTitle(h.kind)}
                onClick={() => openHit(h)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    openHit(h)
                  }
                }}
                role="button"
                tabIndex={0}
              >
                <span class="kind">{t(`kind.${h.kind}`)}</span>
                <div class="bd">
                  <div class="ti" innerHTML={hl(h.title, terms())} />
                  <Show when={h.snippet}>
                    <div class="sn" innerHTML={hl(h.snippet.slice(0, 160), terms())} />
                  </Show>
                </div>
                <span class="go" aria-hidden="true">
                  <Eye />
                </span>
              </div>
            )}
          </For>
        </Show>
      </Show>
    </>
  )
}
