export type TabKind =
  | 'home'
  | 'schedule' | 'notes' | 'essays' | 'search' | 'webresult'
  | 'noteedit' | 'essayedit'
  | 'noteread' | 'essayread'
  | 'settings' | 'personal' | 'prefs' | 'models' | 'about'
  | 'dict' | 'web'
  | 'trash'

export type TrashKind = 'notes' | 'essays' | 'conversations' | 'schedule'

export type LockKind = 'schedule' | 'notes' | 'essays' | 'conversation'

export interface TrashItem {
  id: number
  kind: TrashKind
  deletedAt: number
  title: string | null
}

export type LlmProtocol = 'chat' | 'responses'

export type ChatStatus = 'online' | 'offline' | 'misconfigured' | 'limited'

export interface ThemeSeed {
  primary: string
  bg: string
  text: string
  border: string
  info: string
  warn: string
  danger: string
  success: string
  radius: number
  reduceMotion: boolean
}

export interface CustomTheme {
  id: string
  name: string
  seeds: ThemeSeed
}

export interface Attachment {
  name: string
  size: number
  kind: 'image' | 'file'
  ref?: string
  mime?: string
  dataUrl?: string
}

export interface ActRow {
  v: 2
  level: 'ok' | 'info' | 'warn' | 'err'
  icon: string
  key: string
  params: Record<string, string | number>
  code?: string
}

export interface WebSource {
  title: string
  url: string
  site: string
  date: string
  snippet: string
  content?: string
}

export interface WebResult {
  query: string
  provider: string
  at: number
  sources: WebSource[]
}

export interface MessageRow {
  id: number
  convId: number
  role: 'user' | 'ai'
  text: string
  act: ActRow[] | string | null
  reasoning: string | null
  atts: Attachment[] | null
  web?: WebResult | null
  ts: number
}

export interface ConversationMeta {
  id: number
  title: string
  updatedAt: number
  msgCount: number
  locked?: boolean
}

export interface ScheduleRow {
  id: number
  day: string
  time: string
  title: string
  detail: string
  done: boolean
  locked?: boolean
}

export interface NoteRow {
  id: number
  title: string
  content: string
  updated: number
  locked?: boolean
}

export interface EssayRow {
  id: number
  title: string
  body: string
  updated: number
  locked?: boolean
}

export interface ScheduleUpdate {
  day?: string
  time?: string
  title?: string
  detail?: string
}
export interface NoteUpdate {
  title?: string
  content?: string
}
export interface EssayUpdate {
  title?: string
  body?: string
}

export interface ScheduleCreate {
  day: string
  time: string
  title: string
  detail?: string
}
export interface NoteCreate {
  title: string
  content: string
}
export interface EssayCreate {
  title: string
  body: string
}

export interface SearchHit {
  kind: 'schedule' | 'notes' | 'essays'
  id: number
  title: string
  snippet: string
}

export interface SearchResult {
  hits: SearchHit[]
  ms: number
  expanded: boolean
  terms: string[]
  semantic?: boolean
}

export interface ModelRow {
  id: number
  name: string
  url: string
  key: string
  model: string
  protocol: LlmProtocol
  vision: boolean
}

export interface ProfileRow {
  name: string
  defaultModelId: number | null
  currentModelId: number | null
  currentConvId: number | null
  theme: string
  customThemes: CustomTheme[]
  avatar: string | null
  lang: string
  llmTimeout: number
  semEnabled?: boolean
}

export interface SystemState {
  dataDir: string
  dbOpen: boolean
  readonly?: boolean
  readonlyVersions?: { dataVersion: number; appVersion: number } | null
  rebuilding?: boolean
  semReady?: boolean
  appVersion?: string
}

export interface OpenTab {
  kind: TabKind
  title: string
  titleParams?: Record<string, string | number>
  query?: string
  msgId?: number
}

export interface ChatStart {
  userMsgId: number
  aiMsgId: number
}

export interface ChatChunkEvent {
  aiMsgId: number
  delta: string
}

export interface ChatActEvent {
  aiMsgId: number
  rows: ActRow[]
}

export interface ChatWebConfirmEvent {
  aiMsgId: number
  targets: string[]
  requestId: number
}

export interface ChatReasoningEvent {
  aiMsgId: number
  delta: string
}

export interface ChatDoneEvent {
  aiMsgId: number
  open: OpenTab | null
}

export interface ChatErrorEvent {
  aiMsgId: number
  code: string
  message: string
  params?: Record<string, string | number>
}

export interface ModelTestResult {
  ok: true
  ms: number
  model: string
}

export interface ModelInput {
  id?: number
  name: string
  url: string
  key: string
  model: string
  protocol: LlmProtocol
  vision: boolean
}

export type WebProviderId = 'tavily' | 'brave' | 'bocha' | 'zhipu'

export interface WebEntry {
  id: number
  provider: WebProviderId
  key: string
  endpoint: string
  enabled: boolean
}

export interface WebEntryInput {
  id?: number
  provider: WebProviderId
  key: string
  endpoint: string
  enabled: boolean
}

export interface WebConfig {
  items: WebEntry[]
  currentId: number | null
  confirmBeforeWeb: boolean
  maxRounds: number
}

export interface WebGlobalInput {
  confirmBeforeWeb?: boolean
  maxRounds?: number
}

export interface WebTestResult {
  ok: true
  ms: number
  count: number
}

export interface Diagnostics {
  app: {
    name: string
    version: string
    electron: string
    chrome: string
    node: string
    platform: string
    arch: string
  }
  store: {
    formatVersion: number
    readonly: boolean
    sources: { notes: number; essays: number; conversations: number; messages: number; schedule: number }
    index: { exists: boolean; lastIndexedAt: number; dirty: boolean }
    attachments: number
    models: number
    trash: number
    migratedFrom: string | null
  }
  web: {
    entries: number
    currentProvider: string | null
    available: boolean
    confirmBeforeWeb: boolean
    maxRounds: number
  }
  logs: string
  generatedAt: string
}

export type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; params?: Record<string, string | number> } }

export interface MegalithApi {
  convList: () => Promise<IpcResult<{ conversations: ConversationMeta[]; currentConvId: number | null }>>
  convCreate: () => Promise<IpcResult<{ id: number }>>
  convSwitch: (id: number) => Promise<IpcResult<{ ok: true }>>
  convRename: (id: number, title: string) => Promise<IpcResult<ConversationMeta>>
  convDelete: (id: number) => Promise<IpcResult<{ currentConvId: number | null }>>
  msgList: (convId: number) => Promise<IpcResult<{ messages: MessageRow[] }>>
  chatSend: (convId: number, text: string, atts: Attachment[] | null) => Promise<IpcResult<ChatStart>>
  chatStop: (convId: number) => Promise<IpcResult<{ ok: true }>>

  dataSchedule: () => Promise<IpcResult<{ items: ScheduleRow[] }>>
  dataNotes: () => Promise<IpcResult<{ items: NoteRow[] }>>
  dataEssays: () => Promise<IpcResult<{ items: EssayRow[] }>>
  schToggle: (id: number) => Promise<IpcResult<{ ok: true }>>
  schDelete: (id: number) => Promise<IpcResult<{ ok: true }>>
  noteDelete: (id: number) => Promise<IpcResult<{ ok: true }>>
  essayDelete: (id: number) => Promise<IpcResult<{ ok: true }>>
  schUpdate: (id: number, patch: ScheduleUpdate) => Promise<IpcResult<ScheduleRow>>
  noteUpdate: (id: number, patch: NoteUpdate) => Promise<IpcResult<NoteRow>>
  essayUpdate: (id: number, patch: EssayUpdate) => Promise<IpcResult<EssayRow>>
  schCreate: (item: ScheduleCreate) => Promise<IpcResult<ScheduleRow>>
  noteCreate: (item: NoteCreate) => Promise<IpcResult<NoteRow>>
  essayCreate: (item: EssayCreate) => Promise<IpcResult<EssayRow>>

  itemSetLock: (kind: LockKind, id: number, locked: boolean) => Promise<IpcResult<{ ok: true }>>
  trashList: () => Promise<IpcResult<{ items: TrashItem[] }>>
  trashRestore: (kind: TrashKind, id: number) => Promise<IpcResult<{ ok: true }>>
  trashPurge: (kind: TrashKind, id: number) => Promise<IpcResult<{ ok: true }>>
  trashClear: () => Promise<IpcResult<{ removed: number }>>

  searchQuery: (q: string) => Promise<IpcResult<SearchResult>>
  searchDictGet: () => Promise<IpcResult<{ words: string[] }>>
  searchDictSave: (words: string[]) => Promise<IpcResult<{ words: string[] }>>

  modelList: () => Promise<IpcResult<{ models: ModelRow[]; currentModelId: number | null }>>
  modelGet: (id: number) => Promise<IpcResult<{ id: number; name: string; url: string; key: string; model: string; protocol: LlmProtocol; vision: boolean }>>
  modelSave: (m: ModelInput) => Promise<IpcResult<{ id: number }>>
  modelDelete: (id: number) => Promise<IpcResult<{ ok: true }>>
  modelSetCurrent: (id: number) => Promise<IpcResult<{ ok: true }>>
  modelTest: (id: number) => Promise<IpcResult<ModelTestResult>>

  webConfigGet: () => Promise<IpcResult<WebConfig>>
  webEntrySave: (e: WebEntryInput) => Promise<IpcResult<WebConfig>>
  webEntryDelete: (id: number) => Promise<IpcResult<WebConfig>>
  webSetCurrent: (id: number) => Promise<IpcResult<WebConfig>>
  webGlobalSave: (g: WebGlobalInput) => Promise<IpcResult<WebConfig>>
  webTest: () => Promise<IpcResult<WebTestResult>>
  webProviders: () => Promise<IpcResult<{ providers: Array<{ id: WebProviderId; label: string; needsKey: boolean }> }>>
  webOpenExternal: (url: string) => Promise<IpcResult<{ ok: true }>>

  profileGet: () => Promise<IpcResult<ProfileRow>>
  profileSave: (p: ProfileRow) => Promise<IpcResult<ProfileRow>>
  pickDir: () => Promise<IpcResult<{ dir: string | null }>>

  attWrite: (dataUrl: string, name: string, kind: 'image' | 'file') => Promise<IpcResult<{ ref: string; mime: string; size: number }>>
  attRead: (ref: string, mime?: string) => Promise<IpcResult<{ dataUrl: string }>>

  systemGet: () => Promise<IpcResult<SystemState>>
  dbEnsure: () => Promise<IpcResult<{ opened: boolean }>>
  systemSetDir: (dir: string) => Promise<IpcResult<{ dir: string }>>

  chatStatusGet: () => Promise<IpcResult<{ status: ChatStatus }>>
  onChatStatus: (cb: (status: ChatStatus) => void) => () => void

  onChatChunk: (cb: (e: ChatChunkEvent) => void) => () => void
  onChatReasoning: (cb: (e: ChatReasoningEvent) => void) => () => void
  onChatAct: (cb: (e: ChatActEvent) => void) => () => void
  onChatWebConfirm: (cb: (e: ChatWebConfirmEvent) => void) => () => void
  onChatDone: (cb: (e: ChatDoneEvent) => void) => () => void
  onChatError: (cb: (e: ChatErrorEvent) => void) => () => void

  webConfirmReply: (requestId: number, allowed: boolean) => Promise<IpcResult<{ ok: true }>>

  exportDiagnostics: () => Promise<IpcResult<Diagnostics>>
}
