/* ==================================================================
   状态与基础工具

   数据模型对齐 Electron 期 preload/types.ts：
    - schedule.day 存 ISO（YYYY-MM-DD），显示层用 relDay() 相对化
    - notes.updated / essays.updated 存时间戳（number）
    - 三类对象 + 对话均带 locked（FR-60）
    - trash 为软删除区（FR-62），删除不再直接消失
    - 页签含 home（常驻固定）/ 编辑 / 阅读 / 联网结果 / 回收站
    - 语言为四语（FR-42：简中 / 英 / 法 / 俄，明确不提供繁中）

   重型内核（Tiptap 富文本、Markdown 渲染、mermaid、四语词典、FTS5）
   在原型中以占位呈现，见 NFR-03 修订说明。
   ================================================================== */
const LS_KEY = 'knote.v2';
/** 原型版本号（产品取主进程 app.getVersion()，随 SystemState 下发） */
const APP_VERSION = '1.0.0';

/** 首页是固定页签：不可关闭、恒位于首位、标题不被搜索改写（FR-13 / FR-17） */
const HOME_TAB = { id: 0, kind: 'home', title: '首页' };

/** 四语（FR-42）。demo 界面文案仍为中文，语言仅作为状态与日期格式化的入参 */
const LANGS = [
  ['zh-CN', '简体中文'],
  ['en', 'English'],
  ['fr', 'Français'],
  ['ru', 'Русский']
];

const SEED = {
  profile: {
    name: '', dataDir: '', defaultModelId: null,
    theme: 'dark', customThemes: [], avatar: null, lang: 'zh-CN',
    /** 模型请求超时（秒），FR-50 */
    llmTimeout: 60
  },
  models: [],
  currentModelId: null,
  conversations: [{
    id: 1,
    title: '新对话',
    titleCustom: false,
    locked: false,
    createdAt: Date.now() - 60000,
    updatedAt: Date.now() - 60000,
    messages: [{
      id: 1, role: 'ai', ts: Date.now() - 60000,
      text: '你好，我是 Knote。不用点任何按钮，直接跟我说需求就行。',
      act: null, reasoning: null, atts: null, web: null
    }]
  }],
  currentConvId: 1,
  /** 页签列表。首位恒为首页（FR-13） */
  tabs: [Object.assign({}, HOME_TAB)],
  activeTabId: 0,
  /** 三类列表的视图模式（list / card），三个页签各自独立（ViewToggle） */
  views: { schedule: 'list', notes: 'card', essays: 'card' },
  /**
   * 日程：day 为 ISO。种子用 isoDayOffset() 相对今天生成，
   * 保证任何时候打开原型都能看到「今天 / 明天 / 已过期」三种形态。
   */
  schedule: [
    { id: 1, day: isoDayOffset(0), time: '15:00', title: '产品评审会', detail: '会议室 A · 与产品/设计团队\n\n需要带上原型稿与上一轮的数据结论。', done: false, locked: false },
    { id: 2, day: isoDayOffset(1), time: '09:30', title: '晨跑', detail: '公园 5 公里', done: false, locked: false },
    { id: 3, day: isoDayOffset(2), time: '14:00', title: '看牙医', detail: '中心医院口腔科', done: false, locked: true },
    { id: 4, day: isoDayOffset(-2), time: '10:00', title: '提交季度报告', detail: '已逾期，需要补交或标记完成', done: false, locked: false }
  ],
  notes: [
    {
      id: 1, title: 'Tauri 放弃原因',
      content: '单台 Windows 无法交叉编译 macOS / Linux 包，需各平台原生工具链；本机 cargo check 因缺 MSVC link.exe 失败。\n\n## 结论\n\n改用 Electron，一台机器产出三平台包。',
      updated: Date.now() - 3600000, locked: false
    },
    {
      id: 2, title: '选型定稿',
      content: 'Electron + SolidJS + node:sqlite + SQLite FTS5 + electron-log，electron-builder 单机产出三平台包。\n\n- 数据层无原生模块\n- 派生索引可删可重建',
      updated: Date.now() - 86400000, locked: true
    }
  ],
  essays: [
    {
      id: 1, title: '为什么把 AI 放进日程管理',
      body: '人脑子里想的是「明天下午跟老王碰一下」，而不是「创建事件 14:00-15:00 参与人老王」。\n\nAI 应该把自然语言翻译成结构化条目，让人只描述，不操作。\n\n## 反过来说\n\n如果模型不可用，就不该假装听懂——如实告知原因，同时保证手动通道完整可用。',
      updated: Date.now() - 7200000, locked: false
    }
  ],
  /** 回收站（FR-62）：软删除的内容，可恢复 / 彻底删除 / 清空 */
  trash: [],
  /**
   * 联网能力（FR-63）。demo 不真实联网，仅承载配置界面与结果页签的交互形状。
   * provider: tavily / brave / searxng
   */
  web: { items: [], currentId: null, confirmBeforeWeb: false, maxRounds: 3 },
  /** 搜索自定义词表（系统设置 → 专有名词） */
  searchDict: [],
  /** AI 可用性状态：online / offline / misconfigured / limited（驱动离线横幅，ER-05） */
  chatStatus: 'online',
  /** 数据格式比软件新 → 只读模式（FR-57，驱动只读横幅） */
  readonly: false,
  /** 数据格式版本号（产品由主进程下发；只读横幅展示 v{data} / v{app} 对比） */
  dataFormatVersion: 2
};

let S = load();

function load() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return clone(SEED);
    const p = JSON.parse(raw);
    const s = Object.assign(clone(SEED), p);
    // profile 深合并：旧存档缺 llmTimeout / lang 等字段时补默认值
    s.profile = Object.assign(clone(SEED.profile), p.profile || {});
    if (!Array.isArray(s.profile.customThemes)) s.profile.customThemes = [];
    s.views = Object.assign(clone(SEED.views), p.views || {});
    s.web = Object.assign(clone(SEED.web), p.web || {});
    // 旧字段（overrides/customColors/seedOverrides 与旧自定义条目）的迁移在 theme.js 的 migrateLegacyThemes() 中完成（init 时调用）
    // 旧版本（单条 messages）迁移到多会话结构
    if (!Array.isArray(p.conversations) || !p.conversations.length) {
      const old = Array.isArray(p.messages) ? p.messages : [];
      s.conversations = [{ id: 1, title: '新对话', titleCustom: false, locked: false, createdAt: Date.now(), updatedAt: Date.now(), messages: old }];
      s.currentConvId = 1;
    }
    delete s.messages;
    // 旧存档可能没有这些字段（v1 → v2）
    if (!Array.isArray(s.trash)) s.trash = [];
    if (!Array.isArray(s.searchDict)) s.searchDict = [];
    if (!s.chatStatus) s.chatStatus = 'online';
    // 语言白名单校正：v1 存档可能存着已废止的 zh-TW（违反 FR-42），一律回落简中
    if (!LANGS.some(l => l[0] === s.profile.lang)) s.profile.lang = 'zh-CN';
    // 首页页签必须常驻首位（旧存档可能是空 tabs）
    s.tabs = normalizeTabs(p.tabs);
    if (s.activeTabId == null || !s.tabs.some(t => t.id === s.activeTabId)) s.activeTabId = HOME_TAB.id;
    return s;
  } catch (e) { return clone(SEED); }
}

/** 保证 tabs 首位恒为首页、且只有一个首页页签 */
function normalizeTabs(list) {
  const rest = (Array.isArray(list) ? list : []).filter(t => t && t.kind !== 'home');
  return [Object.assign({}, HOME_TAB)].concat(rest);
}

function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) {} }
function clone(o) { return JSON.parse(JSON.stringify(o)); }

/* ==================================================================
   工具
   ================================================================== */
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
let toastTimer = null;
function toast(msg, isErr) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('err', !!isErr);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2000);
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/** 时间戳 → HH:mm（消息气泡用；列表「更新时间」用 relStamp） */
const hhmm = ts => hhmmOf(ts);
const maskKey = k => !k ? '' : (k.length <= 8 ? '••••' : k.slice(0,4) + '••••' + k.slice(-4));
const curModel = () => S.models.find(m => m.id === S.currentModelId) || null;
const curConv = () => S.conversations.find(c => c.id === S.currentConvId) || S.conversations[0];
function newConversation() {
  const c = { id: Date.now(), title: '新对话', titleCustom: false, locked: false, createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
  S.conversations.unshift(c);
  S.currentConvId = c.id;
  return c;
}
function convTitle(c) {
  if (c.titleCustom && c.title) return c.title;
  const first = c.messages.find(m => m.role === 'user');
  return first ? first.text.slice(0, 24) : (c.title || '新对话');
}
function convMsgCount(c) { return (c.messages || []).length; }

/** 条目数徽标（FR-15）：只有这三类 + 回收站有；回收站为 0 时不显示 */
function countOf(kind) {
  if (kind === 'schedule') return S.schedule.length;
  if (kind === 'notes') return S.notes.length;
  if (kind === 'essays') return S.essays.length;
  if (kind === 'trash') return S.trash.length;
  return null;
}

/** 类型的中文名（demo 界面为中文；产品走 i18n 词典键） */
function typeName(kind) {
  return {
    schedule: '日程', notes: '记事', essays: '随笔', conversations: '对话',
    home: '首页', search: '搜索', webresult: '联网结果',
    noteedit: '记事编辑', essayedit: '随笔编辑',
    noteread: '记事', essayread: '随笔',
    trash: '回收站', settings: '系统设置', personal: '个人信息',
    prefs: '偏好设置', models: '模型管理', about: '关于', dict: '搜索词表', web: '联网能力'
  }[kind] || kind;
}

/** 条目类型 → 可锁定对象的 kind（LockKind） */
const LOCK_KINDS = ['schedule', 'notes', 'essays', 'conversations'];

/* ==================================================================
   标签页状态（对齐 store.ts 的 openTab / findReusable 语义）
   ================================================================== */
let tabSeq = 1;

/**
 * 打开（或复用并激活）一个页签。
 *
 * spec: { kind, title?, query?, itemId?, draft?, msgId? }
 *
 * 复用口径（FR-16）：
 *  - 首页：常驻，「打开首页」= 切过去
 *  - 阅读 / 编辑页签：按 kind + itemId 去重（同一篇只开一个）
 *  - 新建编辑页签（itemId == null）：仅在已有的新建页签**不脏**时复用，脏则新开
 *  - 搜索 / 联网结果：按 kind + query 去重
 *  - 其余：同 kind 复用
 */
function openTab(spec) {
  if (typeof spec === 'string') spec = { kind: spec };
  const kind = spec.kind;
  if (kind === 'home') {
    S.activeTabId = HOME_TAB.id;
    S.tabs = normalizeTabs(S.tabs);
    return HOME_TAB.id;
  }
  const list = S.tabs;
  let tab = findReusable(list, spec);
  if (!tab) {
    tab = { id: tabSeq++, kind: kind };
    if (spec.query != null) tab.query = spec.query;
    if (spec.itemId != null) tab.itemId = spec.itemId;
    if (spec.msgId != null) tab.msgId = spec.msgId;
    if (spec.draft) tab.draft = spec.draft;
    list.push(tab);
  } else {
    // 复用既有页签时刷新其定位参数（同一篇换了 itemId 的情况不会走到这里）
    if (spec.query != null) tab.query = spec.query;
    if (spec.msgId != null) tab.msgId = spec.msgId;
  }
  // 标题：显式传入优先；编辑/阅读页签用对象标题；否则用类型名
  if (spec.title != null) tab.title = spec.title;
  else if (tab.title == null) tab.title = defaultTabTitle(tab);
  S.activeTabId = tab.id;
  return tab.id;
}

function defaultTabTitle(tab) {
  if (tab.itemId != null) {
    const o = findObject(tab.kind, tab.itemId);
    if (o && o.title) return o.title;
  }
  if (tab.query != null) {
    if (tab.kind === 'search') return '搜索：' + tab.query;
    if (tab.kind === 'webresult') return '搜索结果：' + tab.query;
  }
  return typeName(tab.kind);
}

/**
 * 找可复用的页签（FR-16）。
 * 编辑页签与其余页签去重口径不同：编辑按 kind+itemId，否则「编辑 A 时点编辑 B」会跳到 A。
 */
function findReusable(list, spec) {
  const kind = spec.kind;
  if (kind === 'noteread' || kind === 'essayread') {
    return list.find(t => t.kind === kind && t.itemId === spec.itemId);
  }
  if (kind === 'noteedit' || kind === 'essayedit') {
    if (spec.itemId != null) return list.find(t => t.kind === kind && t.itemId === spec.itemId);
    return list.find(t => t.kind === kind && t.itemId == null && t.dirty !== true);
  }
  const q = spec.query != null ? spec.query : null;
  if (q != null) return list.find(t => t.kind === kind && t.query === q);
  return list.find(t => t.kind === kind && t.query == null && t.itemId == null);
}

/** 编辑页签的目标对象 id；新建为 null */
function tabItemId(tab) { return tab && tab.itemId != null ? tab.itemId : null; }

/** 关闭页签（FR-17）。首页不可关闭；关闭活动页签后自动激活相邻页签 */
function closeTab(id) {
  if (id === HOME_TAB.id) return;
  const idx = S.tabs.findIndex(t => t.id === id);
  if (idx < 0) return;
  S.tabs.splice(idx, 1);
  if (S.activeTabId === id) {
    const nxt = S.tabs[idx] || S.tabs[idx - 1];
    S.activeTabId = nxt ? nxt.id : HOME_TAB.id;
  }
}

/** 当前活动页签 */
function activeTab() { return S.tabs.find(t => t.id === S.activeTabId) || null; }

/** 更新活动页签的标题 / 脏标记（编辑面板用） */
function updateActiveTab(patch) {
  const t = activeTab();
  if (!t || t.id === HOME_TAB.id) return;
  Object.assign(t, patch);
}

/* ==================================================================
   对象查找与增删改（三类对象统一走这里，锁定判定集中）
   ================================================================== */
function collection(kind) {
  if (kind === 'schedule') return S.schedule;
  if (kind === 'notes') return S.notes;
  if (kind === 'essays') return S.essays;
  if (kind === 'conversations') return S.conversations;
  return null;
}

function findObject(kind, id) {
  const c = collection(kind);
  return c ? c.find(x => x.id === id) : null;
}

/** 编辑页签 kind → 数据 kind */
function dataKindOf(tabKind) {
  if (tabKind === 'noteedit' || tabKind === 'noteread') return 'notes';
  if (tabKind === 'essayedit' || tabKind === 'essayread') return 'essays';
  return tabKind;
}

/** 新条目 id（与产品一致：Date.now()） */
function newId() { return Date.now(); }

/**
 * 移入回收站（FR-62）。软删除：payload 存进 trash，原集合移除。
 * 返回 true 表示成功；锁定条目返回 false（调用方提示 ITEM_LOCKED）。
 */
function moveToTrash(kind, id) {
  const c = collection(kind);
  if (!c) return false;
  const idx = c.findIndex(x => x.id === id);
  if (idx < 0) return false;
  const item = c[idx];
  if (item.locked) return false;
  S.trash.unshift({
    id: id,
    kind: kind === 'schedule' ? 'schedule' : kind,
    deletedAt: Date.now(),
    payload: clone(item)
  });
  c.splice(idx, 1);
  return true;
}

/** 从回收站恢复（FR-62a）：payload 移回原集合 */
function restoreFromTrash(kind, id) {
  const idx = S.trash.findIndex(x => x.kind === kind && x.id === id);
  if (idx < 0) return false;
  const c = collection(kind);
  if (!c) return false;
  const entry = S.trash[idx];
  // 恢复后解除锁定态之外的原样；若同 id 已存在则放弃（不应发生）
  if (c.some(x => x.id === entry.payload.id)) { S.trash.splice(idx, 1); return true; }
  c.unshift(clone(entry.payload));
  S.trash.splice(idx, 1);
  return true;
}

/** 彻底删除一条（FR-62b，不可恢复） */
function purgeFromTrash(kind, id) {
  const idx = S.trash.findIndex(x => x.kind === kind && x.id === id);
  if (idx < 0) return false;
  S.trash.splice(idx, 1);
  return true;
}

/** 清空回收站（FR-62d），返回删除条数 */
function clearTrash() {
  const n = S.trash.length;
  S.trash = [];
  return n;
}

/** 回收站条目的展示标题（payload 不可读时为 null，UI 显示占位） */
function trashTitle(entry) {
  const p = entry && entry.payload;
  if (!p) return null;
  return p.title || null;
}

/** 锁定 / 解锁（FR-60）。conversations 仅防删语义 */
function setLock(kind, id, locked) {
  if (kind === 'conversations') {
    const c = S.conversations.find(x => x.id === id);
    if (!c) return false;
    c.locked = locked;
    return true;
  }
  const o = findObject(kind, id);
  if (!o) return false;
  o.locked = locked;
  return true;
}

/** 解锁需二次确认（FR-60a，文案对齐产品 unlock.*）：返回 true 表示已解锁 */
function unlockWithConfirm(kind, id, title) {
  const what = typeName(kind);
  const ok = confirm('解锁这条' + what + '？\n\n解锁后它可以被编辑和删除。\n\n（确定解锁 / 取消）');
  if (!ok) return false;
  return setLock(kind, id, false);
}

/* ==================================================================
   日程：完成态切换 / 过期判定
   ================================================================== */
function toggleDone(id) {
  const s = S.schedule.find(x => x.id === id);
  if (!s || s.locked) return false;
  s.done = !s.done;
  return true;
}

/** 是否已过期（早于今天且未完成） */
function isOverdue(s) {
  return !s.done && isIsoDay(s.day) && s.day < todayIso();
}

/** 过期未完成条数（首页警示 chip） */
function overdueCount() {
  return S.schedule.filter(isOverdue).length;
}

/** 某 ISO 日的日程（按时间升序） */
function scheduleOfDay(iso) {
  return S.schedule.filter(s => s.day === iso).sort((a, b) => a.time.localeCompare(b.time));
}

/** 月历分组用：ISO 日 → 当日日程 Map */
function scheduleByDay() {
  const m = new Map();
  S.schedule.forEach(s => {
    if (!isIsoDay(s.day)) return;
    const arr = m.get(s.day) || [];
    arr.push(s);
    m.set(s.day, arr);
  });
  return m;
}

/** 6×7 月历格子：从展示月 1 号所在周的周日开始，42 格铺满 */
function calCells(viewMonth) {
  const first = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1);
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
  const today = todayIso();
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const iso = isoDay(d);
    cells.push({
      iso: iso,
      num: d.getDate(),
      inMonth: d.getMonth() === viewMonth.getMonth(),
      isToday: iso === today
    });
  }
  return cells;
}

/* ==================================================================
   最近对话
   ================================================================== */
function recentConversations(n) {
  return S.conversations.slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, n || 5);
}

/* ==================================================================
   待发送附件：{ name, size, kind: 'image'|'file', dataUrl? }
   ================================================================== */
let pendingFiles = [];
