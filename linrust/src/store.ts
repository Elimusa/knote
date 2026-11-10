import { createSignal } from 'solid-js'
import type {
  ActRow,
  Attachment,
  ChatStatus,
  ConversationMeta,
  EssayRow,
  LockKind,
  MessageRow,
  ModelRow,
  NoteRow,
  ProfileRow,
  ScheduleRow,
  SystemState,
  TabKind,
  TrashItem,
  WebConfig
} from './preload/types'
import { api, unwrap } from './ipc'
import { setLocale, t, errText } from './i18n'
import { daucusToast, daucusConfirm } from './daucus/store'

export { api, unwrap }

export const [system, setSystem] = createSignal<SystemState | null>(null)
export const [startupError, setStartupError] = createSignal<string | null>(null)
export const [profile, setProfile] = createSignal<ProfileRow | null>(null)
export const [models, setModels] = createSignal<ModelRow[]>([])
export const [currentModelId, setCurrentModelId] = createSignal<number | null>(null)

export const [conversations, setConversations] = createSignal<ConversationMeta[]>([])
export const [currentConvId, setCurrentConvId] = createSignal<number | null>(null)
export const [messages, setMessages] = createSignal<MessageRow[]>([])

export interface Tab {
  id: number
  kind: TabKind
  titleKey: string
  titleParams?: Record<string, string | number>
  query?: string
  msgId?: number
  itemId?: number | null
  draft?: { title?: string; body?: string }
  dirty?: boolean
}

export const HOME_TAB: Tab = { id: 0, kind: 'home', titleKey: 'nav.home' }

export const [tabs, setTabs] = createSignal<Tab[]>([HOME_TAB])
export const [scheduleDirty, setScheduleDirty] = createSignal(false)
export const [activeTabId, setActiveTabId] = createSignal<number | null>(HOME_TAB.id)

export const [schedule, setSchedule] = createSignal<ScheduleRow[]>([])
export const [notes, setNotes] = createSignal<NoteRow[]>([])
export const [essays, setEssays] = createSignal<EssayRow[]>([])
export const [trash, setTrash] = createSignal<TrashItem[]>([])

export type PanelView = 'list' | 'card'
export const [scheduleView, setScheduleView] = createSignal<PanelView>('list')
export const [notesView, setNotesView] = createSignal<PanelView>('card')
export const [essaysView, setEssaysView] = createSignal<PanelView>('card')

export function toast(text: string, isErr = false): void {
  daucusToast(text, isErr)
}

export const [modelFormOpen, setModelFormOpen] = createSignal(false)
export const [editingModelId, setEditingModelId] = createSignal<number | null>(null)

export const [webConfig, setWebConfig] = createSignal<WebConfig | null>(null)
export async function refreshWeb(): Promise<void> {
  const c = await unwrap(api().webConfigGet())
  setWebConfig(c)
}
export const [webFormOpen, setWebFormOpen] = createSignal(false)
export const [editingWebId, setEditingWebId] = createSignal<number | null>(null)
export function openWebAdd(): void {
  setEditingWebId(null)
  setWebFormOpen(true)
}
export function openWebEdit(id: number): void {
  setEditingWebId(id)
  setWebFormOpen(true)
}

export const [drawerScheduleId, setDrawerScheduleId] = createSignal<number | 'new' | null>(null)

export const [detailScheduleId, setDetailScheduleId] = createSignal<number | null>(null)

export function openScheduleDrawer(id: number | null): void {
  setDetailScheduleId(null)
  setDrawerScheduleId(id ?? 'new')
}
export function closeScheduleDrawer(): void {
  setDrawerScheduleId(null)
}

export function openScheduleDetail(id: number): void {
  setDrawerScheduleId(null)
  setDetailScheduleId(id)
}
export function closeScheduleDetail(): void {
  setDetailScheduleId(null)
}

export const [streamingMsgId, setStreamingMsgId] = createSignal<number | null>(null)
export const [streamingConvId, setStreamingConvId] = createSignal<number | null>(null)
export const [streamText, setStreamText] = createSignal('')
export const [streamReasoning, setStreamReasoning] = createSignal('')
export const [streamActs, setStreamActs] = createSignal<ActRow[]>([])

export const [chatStatus, setChatStatus] = createSignal<ChatStatus>('online')

let tabSeq = 1

export interface OpenTabSpec {
  kind: TabKind
  titleKey: string
  titleParams?: Record<string, string | number>
  query?: string
  msgId?: number
  itemId?: number | null
  draft?: { title?: string; body?: string }
}

function findReusable(list: Tab[], spec: OpenTabSpec): Tab | undefined {
  if (spec.kind === 'noteread' || spec.kind === 'essayread') {
    return list.find((t) => t.kind === spec.kind && t.itemId === spec.itemId)
  }
  if (spec.kind === 'noteedit' || spec.kind === 'essayedit') {
    if (spec.itemId != null) return list.find((t) => t.kind === spec.kind && t.itemId === spec.itemId)
    return list.find((t) => t.kind === spec.kind && t.itemId == null && t.dirty !== true)
  }
  const q = spec.query ?? null
  return list.find((t) => t.kind === spec.kind && (t.query == null ? q == null : t.query === q))
}

export function openTab(spec: OpenTabSpec): number {
  if (spec.kind === 'home') {
    setActiveTabId(HOME_TAB.id)
    return HOME_TAB.id
  }
  const list = tabs()
  let tab = findReusable(list, spec)
  if (!tab) {
    tab = { id: tabSeq++, kind: spec.kind, titleKey: spec.titleKey }
    if (spec.titleParams) tab.titleParams = spec.titleParams
    if (spec.query != null) tab.query = spec.query
    if (spec.msgId != null) tab.msgId = spec.msgId
    if (spec.itemId !== undefined) tab.itemId = spec.itemId
    if (spec.draft) tab.draft = spec.draft
    setTabs([...list, tab])
  } else {
    const target = tab
    setTabs(
      list.map((t) =>
        t.id === target.id
          ? {
              ...t,
              titleKey: spec.titleKey,
              ...(spec.msgId != null ? { msgId: spec.msgId } : {}),
              ...(spec.draft ? { draft: spec.draft } : {})
            }
          : t
      )
    )
  }
  setActiveTabId(tab.id)
  return tab.id
}

export function updateTab(id: number, patch: Partial<Omit<Tab, 'id' | 'kind'>>): void {
  setTabs(tabs().map((t) => (t.id === id ? { ...t, ...patch } : t)))
}

async function confirmIfDirty(tab: Tab | undefined): Promise<boolean> {
  if (!tab?.dirty) return true
  return daucusConfirm({
    title: t('editor.discard.title'),
    message: t('editor.discard.msg'),
    okText: t('editor.discard.ok'),
    cancelText: t('daucus.cancel'),
    kind: 'warn'
  })
}

export async function switchTab(id: number): Promise<void> {
  const cur = activeTabId()
  if (cur === id) return
  const from = tabs().find((t) => t.id === cur)
  if (!(await confirmIfDirty(from))) return
  if (from?.dirty) updateTab(from.id, { dirty: false })
  setActiveTabId(id)
}

export async function closeTab(id: number): Promise<void> {
  if (id === HOME_TAB.id) return
  const list = tabs()
  const idx = list.findIndex((t) => t.id === id)
  if (idx < 0) return
  if (!(await confirmIfDirty(list[idx]))) return
  const next = list.filter((t) => t.id !== id)
  setTabs(next)
  if (activeTabId() === id) {
    const nxt = next[idx] ?? next[idx - 1]
    setActiveTabId(nxt ? nxt.id : null)
  }
}

export function updateActiveTab(
  titleKey: string,
  query: string,
  titleParams?: Record<string, string | number>
): void {
  const id = activeTabId()
  if (id == null || id === HOME_TAB.id) return
  setTabs(tabs().map((t) => (t.id === id ? { ...t, titleKey, titleParams, query } : t)))
}

export function openNoteEditor(id: number | null, draft?: { title?: string; body?: string }): void {
  openTab({
    kind: 'noteedit',
    titleKey: id == null ? 'tab.noteedit.new' : 'tab.noteedit',
    itemId: id,
    ...(id == null && draft?.title ? { titleParams: { title: draft.title } } : {}),
    ...(draft ? { draft } : {})
  })
}

export function openEssayEditor(id: number | null, draft?: { title?: string; body?: string }): void {
  openTab({
    kind: 'essayedit',
    titleKey: id == null ? 'tab.essayedit.new' : 'tab.essayedit',
    itemId: id,
    ...(id == null && draft?.title ? { titleParams: { title: draft.title } } : {}),
    ...(draft ? { draft } : {})
  })
}

export function openNoteReader(id: number): void {
  const title = notes().find((r) => r.id === id)?.title ?? ''
  openTab({ kind: 'noteread', titleKey: 'tab.noteread', itemId: id, titleParams: { title } })
}

export function openEssayReader(id: number): void {
  const title = essays().find((r) => r.id === id)?.title ?? ''
  openTab({ kind: 'essayread', titleKey: 'tab.essayread', itemId: id, titleParams: { title } })
}

export async function saveProfilePatch(patch: Partial<ProfileRow>): Promise<ProfileRow | null> {
  const p = profile()
  if (!p) return null
  const next: ProfileRow = { ...p, ...patch }
  await unwrap(api().profileSave(next))
  setProfile(next)
  if (patch.lang !== undefined) setLocale(patch.lang)
  return next
}

export async function refreshSystem(): Promise<SystemState> {
  const s = await unwrap(api().systemGet())
  setSystem(s)
  return s
}

export async function ensureDb(): Promise<boolean> {
  const r = await unwrap(api().dbEnsure())
  await refreshSystem()
  return r.opened
}

export async function setSystemDir(dir: string): Promise<void> {
  await unwrap(api().systemSetDir(dir))
  await refreshSystem()
}

export async function refreshProfile(): Promise<void> {
  const p = await unwrap(api().profileGet())
  setProfile(p)
  setCurrentModelId(p.currentModelId)
  setLocale(p.lang)
}

export async function refreshModels(): Promise<void> {
  const r = await unwrap(api().modelList())
  setModels(r.models)
  setCurrentModelId(r.currentModelId)
}

export async function refreshConversations(): Promise<void> {
  const r = await unwrap(api().convList())
  setConversations(r.conversations)
  setCurrentConvId(r.currentConvId)
}

export async function renameConversation(id: number, title: string): Promise<void> {
  await unwrap(api().convRename(id, title))
  await refreshConversations()
}

export async function deleteConversation(id: number): Promise<void> {
  const r = await unwrap(api().convDelete(id))
  await refreshConversations()
  setCurrentConvId(r.currentConvId)
  if (streamingConvId() === id) {
    setStreamingMsgId(null)
    setStreamingConvId(null)
    setStreamText('')
    setStreamReasoning('')
  }
  await refreshMessages()
  await refreshTrash().catch(() => undefined)
}

export async function refreshMessages(): Promise<void> {
  const id = currentConvId()
  if (id == null) {
    setMessages([])
    return
  }
  const r = await unwrap(api().msgList(id))
  setMessages(r.messages)
}

export async function refreshData(): Promise<void> {
  const [s, n, e] = await Promise.all([
    unwrap(api().dataSchedule()),
    unwrap(api().dataNotes()),
    unwrap(api().dataEssays())
  ])
  setSchedule(s.items)
  setNotes(n.items)
  setEssays(e.items)
  await refreshTrash().catch(() => undefined)
}

export async function refreshTrash(): Promise<void> {
  const r = await unwrap(api().trashList())
  setTrash(r.items)
}

export async function toggleItemLock(kind: LockKind, id: number, next: boolean): Promise<void> {
  if (!next) {
    const what = t(`kind.${kind}`)
    const ok = await daucusConfirm({
      title: t('unlock.title', { what }),
      message: t('unlock.msg'),
      okText: t('unlock.ok'),
      cancelText: t('daucus.cancel'),
      kind: 'warn'
    })
    if (!ok) return
  }
  await unwrap(api().itemSetLock(kind, id, next))
  if (kind === 'conversation') {
    await refreshConversations()
  } else {
    await refreshData()
  }
}

export async function sendAndOpen(text: string, atts: Attachment[] | null): Promise<void> {
  let convId = currentConvId()
  if (convId == null) {
    const c = await unwrap(api().convCreate())
    convId = c.id
    setCurrentConvId(convId)
  }
  const start = await unwrap(api().chatSend(convId, text, atts))
  await refreshMessages()
  await refreshConversations()
  setStreamingMsgId(start.aiMsgId)
  setStreamingConvId(convId)
  setStreamText('')
  setStreamReasoning('')
  setStreamActs([])
}

export async function stopChat(): Promise<void> {
  const convId = streamingConvId()
  if (convId == null) return
  await unwrap(api().chatStop(convId)).catch(() => undefined)
}

export function initChatStream(): void {
  api().onChatChunk((e) => {
    if (streamingMsgId() !== e.aiMsgId) return
    setStreamText((prev) => prev + e.delta)
  })

  api().onChatReasoning((e) => {
    if (streamingMsgId() !== e.aiMsgId) return
    setStreamReasoning((prev) => prev + e.delta)
  })

  api().onChatAct((e) => {
    if (streamingMsgId() !== e.aiMsgId) return
    setStreamActs((prev) => [...prev, ...e.rows])
  })

  api().onChatWebConfirm((e) => {
    void (async () => {
      const allowed = await daucusConfirm({
        title: t('web.confirmTitle'),
        message: t('web.confirmMsg', { targets: e.targets.join('\n') }),
        okText: t('web.confirmOk'),
        cancelText: t('web.confirmCancel')
      })
      await unwrap(api().webConfirmReply(e.requestId, allowed)).catch(() => undefined)
    })()
  })

  api().onChatDone((e) => {
    const finish = async (): Promise<void> => {
      try {
        await refreshMessages()
      } finally {
        setStreamingMsgId(null)
        setStreamingConvId(null)
        setStreamText('')
        setStreamReasoning('')
        setStreamActs([])
      }
      await refreshData()
      await refreshConversations()
      if (e.open) {
        openTab({
          kind: e.open.kind,
          titleKey: e.open.title,
          query: e.open.query,
          titleParams: e.open.titleParams,
          msgId: e.open.msgId
        })
      }
    }
    void finish()
  })

  api().onChatError((e) => {
    setStreamingMsgId(null)
    setStreamingConvId(null)
    setStreamText('')
    setStreamReasoning('')
    setStreamActs([])
    void refreshMessages().catch(() => undefined)
    toast(errText(e), true)
  })

  api().onChatStatus((status) => setChatStatus(status))
  void unwrap(api().chatStatusGet())
    .then((r) => setChatStatus(r.status))
    .catch(() => undefined)
}
