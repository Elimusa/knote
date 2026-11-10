import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type {
  ChatStart,
  ChatStatus,
  ConversationMeta,
  Diagnostics,
  EssayRow,
  IpcResult,
  LlmProtocol,
  MegalithApi,
  MessageRow,
  ModelRow,
  ModelTestResult,
  NoteRow,
  ProfileRow,
  ScheduleRow,
  SearchResult,
  SystemState,
  TrashItem,
  WebConfig,
  WebProviderId,
  WebTestResult
} from './preload/types'

type Res<T> = Promise<IpcResult<T>>
type OkFlag = { ok: true }
type IdResult = { id: number }

function call<T>(cmd: string, req: object = {}): Res<T> {
  return invoke<IpcResult<T>>(cmd, { req }).catch(
    (e: unknown): IpcResult<T> => ({
      ok: false,
      error: { code: 'MEGALITH_IPC_FAILED', message: String(e) }
    })
  )
}

function on<T>(event: string, cb: (payload: T) => void): () => void {
  let unlisten: (() => void) | null = null
  let cancelled = false
  void listen<T>(event, (e) => cb(e.payload))
    .then((fn) => {
      if (cancelled) fn()
      else unlisten = fn
    })
    .catch((e) => console.warn(`[tauri] listen(${event}) failed`, e))
  return () => {
    cancelled = true
    unlisten?.()
    unlisten = null
  }
}

export const tauriApi: MegalithApi = {
  convList: () =>
    call<{ conversations: ConversationMeta[]; currentConvId: number | null }>('conv_list'),
  convCreate: () => call<IdResult>('conv_create'),
  convSwitch: (id) => call<OkFlag>('conv_switch', { id }),
  convRename: (id, title) => call<ConversationMeta>('conv_rename', { id, title }),
  convDelete: (id) => call<{ currentConvId: number | null }>('conv_delete', { id }),
  msgList: (convId) => call<{ messages: MessageRow[] }>('msg_list', { convId }),
  chatSend: (convId, text, atts) =>
    call<ChatStart>('chat_send', { convId, text, atts }),
  chatStop: (convId) => call<OkFlag>('chat_stop', { convId }),

  dataSchedule: () => call<{ items: ScheduleRow[] }>('data_schedule'),
  dataNotes: () => call<{ items: NoteRow[] }>('data_notes'),
  dataEssays: () => call<{ items: EssayRow[] }>('data_essays'),
  schToggle: (id) => call<OkFlag>('sch_toggle', { id }),
  schDelete: (id) => call<OkFlag>('sch_delete', { id }),
  noteDelete: (id) => call<OkFlag>('note_delete', { id }),
  essayDelete: (id) => call<OkFlag>('essay_delete', { id }),
  schUpdate: (id, patch) => call<ScheduleRow>('sch_update', { id, ...patch }),
  noteUpdate: (id, patch) => call<NoteRow>('note_update', { id, ...patch }),
  essayUpdate: (id, patch) => call<EssayRow>('essay_update', { id, ...patch }),
  schCreate: (item) => call<ScheduleRow>('sch_create', item),
  noteCreate: (item) => call<NoteRow>('note_create', item),
  essayCreate: (item) => call<EssayRow>('essay_create', item),

  itemSetLock: (kind, id, locked) => call<OkFlag>('item_set_lock', { kind, id, locked }),
  trashList: () => call<{ items: TrashItem[] }>('trash_list'),
  trashRestore: (kind, id) => call<OkFlag>('trash_restore', { kind, id }),
  trashPurge: (kind, id) => call<OkFlag>('trash_purge', { kind, id }),
  trashClear: () => call<{ removed: number }>('trash_clear'),

  searchQuery: (q) => call<SearchResult>('search_query', { q }),
  searchDictGet: () => call<{ words: string[] }>('search_dict_get'),
  searchDictSave: (words) => call<{ words: string[] }>('search_dict_save', { words }),

  modelList: () => call<{ models: ModelRow[]; currentModelId: number | null }>('model_list'),
  modelGet: (id) =>
    call<{
      id: number
      name: string
      url: string
      key: string
      model: string
      protocol: LlmProtocol
      vision: boolean
    }>('model_get', { id }),
  modelSave: (m) => call<IdResult>('model_save', m),
  modelDelete: (id) => call<OkFlag>('model_delete', { id }),
  modelSetCurrent: (id) => call<OkFlag>('model_set_current', { id }),
  modelTest: (id) => call<ModelTestResult>('model_test', { id }),

  webConfigGet: () => call<WebConfig>('web_config_get'),
  webEntrySave: (e) => call<WebConfig>('web_entry_save', e),
  webEntryDelete: (id) => call<WebConfig>('web_entry_delete', { id }),
  webSetCurrent: (id) => call<WebConfig>('web_set_current', { id }),
  webGlobalSave: (g) => call<WebConfig>('web_global_save', g),
  webTest: () => call<WebTestResult>('web_test'),
  webProviders: () =>
    call<{ providers: Array<{ id: WebProviderId; label: string; needsKey: boolean }> }>(
      'web_providers'
    ),
  webOpenExternal: (url) => call<OkFlag>('web_open_external', { url }),

  profileGet: () => call<ProfileRow>('profile_get'),
  profileSave: (p) => call<ProfileRow>('profile_save', { profile: p }),
  pickDir: () => call<{ dir: string | null }>('pick_dir'),
  attWrite: (dataUrl, name, kind) =>
    call<{ ref: string; mime: string; size: number }>('att_write', { dataUrl, name, kind }),
  attRead: (ref, mime) => call<{ dataUrl: string }>('att_read', { ref, mime }),

  systemGet: () => call<SystemState>('system_get'),
  dbEnsure: () => call<{ opened: boolean }>('db_ensure'),
  systemSetDir: (dir) => call<{ dir: string }>('system_set_dir', { dir }),

  chatStatusGet: () => call<{ status: ChatStatus }>('chat_status_get'),
  exportDiagnostics: () => call<Diagnostics>('export_diagnostics'),

  onChatStatus: (cb) => on<{ status: ChatStatus }>('chat:status', (p) => cb(p.status)),
  onChatChunk: (cb) => on('chat:chunk', cb),
  onChatReasoning: (cb) => on('chat:reasoning', cb),
  onChatAct: (cb) => on('chat:act', cb),
  onChatWebConfirm: (cb) => on('chat:webConfirm', cb),
  onChatDone: (cb) => on('chat:done', cb),
  onChatError: (cb) => on('chat:error', cb),

  webConfirmReply: (requestId, allowed) =>
    call<OkFlag>('web_confirm_reply', { requestId, allowed })
}
