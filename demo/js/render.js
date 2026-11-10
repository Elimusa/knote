/* ==================================================================
   渲染：左栏对话 / 页签 / 路由 / 横幅 / 抽屉

   与产品的对应关系：
    - renderTop / renderModelSelect   ← ChatTop.tsx 顶部区
    - renderHistory                   ← ChatTop.tsx 历史对话弹层（含改名/删除/锁定）
    - renderMessages                  ← MessageList.tsx（流式 / reasoning / act / 联网入口）
    - renderTabs / renderPanel        ← TabBar.tsx + WorkPane.tsx
    - renderBanners                   ← OfflineBanner.tsx + ReadOnlyBanner.tsx
    - 抽屉                            ← ScheduleDrawer.tsx + ScheduleViewDrawer.tsx

   重型内核以占位呈现（见需求文档 NFR-03 修订）：
    Tiptap 富文本、Markdown 预览、mermaid、四语词典、FTS5、真实流式与联网。
   ================================================================== */

/* ==================================================================
   流式对话状态（对齐 store.ts 的 streamingMsgId / streamText / streamReasoning / streamActs）
   ================================================================== */
const stream = {
  active: false,
  msgId: null,
  convId: null,
  text: '',
  reasoning: '',
  acts: [],
  timer: null,
  /** 展开的思考流（reasoning 折叠态由 UI 局部维护，重渲染后保留） */
  reasoningOpen: false
};

/** 中断流式（停止按钮）：保留已收文本，落一条 stop 动作行 */
function stopStream() {
  if (!stream.active) return;
  clearTimeout(stream.timer);
  const conv = S.conversations.find(c => c.id === stream.convId);
  const m = conv && conv.messages.find(x => x.id === stream.msgId);
  if (m) {
    m.text = stream.text;
    m.reasoning = stream.reasoning || null;
    m.act = actsBlock([demoAct('stop', '已停止', '生成被中断，已收到的内容保留')]);
    m.ts = Date.now();
  }
  stream.active = false;
  stream.timer = null;
  save();
  renderMessages();
  syncSend();
}

/**
 * 构造一条 act 行（返回 `.act-row`，不含外层容器）。
 *
 * 产品的 act 是结构化 ActRow（含词典键），渲染层按 locale 查词典；
 * demo 不移植 2,671 行词典，故走产品同样支持的 **string 形态**
 * （preload/types.ts: `act: ActRow[] | string | null`，string 为 xp01~03 兼容形式），
 * 由这里拼出与 `.act-row.lv-*` 同构的 HTML，视觉分级与图标保持一致。
 */
function demoAct(level, head, rest, iconName) {
  const icon = iconName || (level === 'err' ? 'circle-x' : level === 'warn' ? 'triangle-alert' : level === 'info' ? 'info' : level === 'stop' ? 'square' : 'check');
  const lv = level === 'stop' ? 'warn' : level;
  const txt = rest ? '<b class="lv-' + lv + '">' + esc(head) + '</b>' + esc(' · ' + rest) : esc(head);
  return '<div class="act-row lv-' + lv + '">' + ico(icon, 12) + '<span>' + txt + '</span></div>';
}

/** 把若干 act 行包进 `.act.act-v2` 容器（无行则返回空串） */
function actsBlock(rows) {
  return (rows && rows.length) ? '<div class="act act-v2">' + rows.join('') + '</div>' : '';
}

/* ==================================================================
   左栏顶部：头像 / 模型下拉
   ================================================================== */
function renderTop() {
  const p = S.profile;
  const av = $('#avatar');
  if (p.avatar) {
    av.style.backgroundImage = 'url(' + p.avatar + ')';
    av.textContent = '';
  } else {
    av.style.backgroundImage = '';
    av.textContent = (p.name && p.name.trim()) ? p.name.trim().charAt(0).toUpperCase() : 'U';
  }
  renderModelSelect();
  renderTrashBadge();
}

/** 输入区第三行的模型下拉 */
function renderModelSelect() {
  const sel = $('#ciModel');
  const has = S.models.length > 0;
  sel.disabled = !has;
  sel.innerHTML = has
    ? S.models.map(m => '<option value="' + m.id + '"' + (m.id === S.currentModelId ? ' selected' : '') + '>' + esc(m.name) + '</option>').join('')
    : '<option>未配置模型</option>';
}

/** 头像菜单里的回收站条数（FR-15：为 0 不显示） */
function renderTrashBadge() {
  const el = $('#popTrashN');
  if (!el) return;
  const n = S.trash.length;
  el.textContent = n > 0 ? String(n) : '';
  el.style.display = n > 0 ? '' : 'none';
}

/* ==================================================================
   历史对话列表（含悬停行内操作：锁定 / 改名 / 删除）
   ================================================================== */
function renderHistory() {
  const box = $('#popHistory');
  const list = S.conversations.slice().sort((a, b) => b.updatedAt - a.updatedAt);
  if (!list.length) {
    box.innerHTML = '<div class="pop-head">历史对话</div><div class="hist-empty">暂无历史对话</div>';
    return;
  }
  box.innerHTML = '<div class="pop-head">历史对话</div>' +
    list.map(c => {
      const locked = !!c.locked;
      const dis = S.readonly ? ' disabled' : ''; // 只读模式禁用全部写动作
      return '<div class="hist obj' + (c.id === S.currentConvId ? ' active' : '') + (locked ? ' locked' : '') + '" data-conv="' + c.id + '">' +
        '<div class="t">' + (locked ? '<span class="lockmark" title="已锁定 · 不会被删除">' + ico('lock', 11) + '</span>' : '') + esc(convTitle(c)) + '</div>' +
        '<div class="m">' + convMsgCount(c) + ' 条 · ' + fullStamp(c.updatedAt) + '</div>' +
        '<div class="oa">' +
          '<button class="' + (locked ? 'lockbtn on' : 'lockbtn') + '" data-conv-lock="' + c.id + '" title="' + (locked ? '已锁定 · 点击解锁' : '锁定（防止误删，仍可继续对话）') + '"' + dis + '>' + ico(locked ? 'lock-open' : 'lock', 12) + '</button>' +
          '<button data-conv-rename="' + c.id + '" title="重命名"' + dis + '>' + ico('pencil', 12) + '</button>' +
          // 已锁定对话不显示删除入口（FR-60b）
          (locked ? '' : '<button class="del" data-conv-del="' + c.id + '" title="删除对话（移入回收站，可恢复；不影响日程/记事/随笔）"' + dis + '>' + ico('trash', 12) + '</button>') +
        '</div>' +
      '</div>';
    }).join('');
}

/* ==================================================================
   聊天消息（流式 / reasoning 折叠 / act / 联网结果入口 / 附件）
   ================================================================== */
function renderMessages() {
  const box = $('#messages');
  const conv = curConv();
  const msgs = conv ? conv.messages : [];
  // 产品消息区无空态文案（chat.empty 为死键，未渲染）：空对话即空白区
  box.innerHTML = msgs.map(m => {
    const isStreaming = stream.active && m.id === stream.msgId;
    const text = isStreaming ? stream.text : (m.text || '');
    const reasoning = isStreaming ? stream.reasoning : (m.reasoning || '');
    const acts = isStreaming ? (stream.acts.length ? '<div class="act act-v2">' + stream.acts.join('') + '</div>' : '') : (m.act || '');
    return '<div class="msg ' + m.role + '">' +
      '<div class="who">' + (m.role === 'user' ? '你' : 'Knote') + ' · ' + fullStamp(m.ts) + '</div>' +
      '<div class="bubble">' +
        attListHtml(m.atts) +
        reasoningHtml(reasoning, !isStreaming) +
        esc(text) +
        (isStreaming
          ? (text
              ? '<span class="cursor">▌</span>'
              : (reasoning ? '' : '<span class="typing-dots">正在思考…</span>'))
          : '') +
        acts +
        webEntryHtml(m, isStreaming) +
      '</div>' +
    '</div>';
  }).join('');
  box.scrollTop = box.scrollHeight;
}

/** 附件区：图片缩略 / 文件 chip / 缺失占位（ER-09） */
function attListHtml(atts) {
  if (!atts || !atts.length) return '';
  const inner = atts.map(a => {
    if (a.kind === 'image') {
      return a.dataUrl
        ? '<img src="' + a.dataUrl + '" style="width:72px;height:72px;object-fit:cover;border-radius:6px;border:1px solid var(--border)" alt="">'
        : '<span class="att-missing">' + ico('image', 14) + '<br>附件缺失</span>';
    }
    return '<span class="att-chip">' + ico('paperclip', 11) + ' ' + esc(a.name) + '</span>';
  }).join('');
  return '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:7px">' + inner + '</div>';
}

/**
 * 思考流（推理模型）。默认折叠为单行摘要，点击展开。
 * 展开态存在 stream.reasoningOpen（流式期间）或 DOM 局部（落定后），重渲染不丢。
 */
function reasoningHtml(text, done) {
  if (!text) return '';
  const open = done ? false : stream.reasoningOpen;
  const lines = text.split('\n').filter(l => l.trim());
  const last = lines.length ? lines[lines.length - 1].trim() : '';
  const tail = last.length > 60 ? '…' + last.slice(-60) : last;
  return '<div class="reasoning' + (open ? ' open' : '') + (done ? ' done' : '') + '">' +
    '<button type="button" class="reasoning-head" data-reasoning-toggle="1">' +
      ico('brain', 11) + (done ? '思考过程' : '正在思考…') +
      (open ? '' : '<span class="reasoning-tail">' + esc(tail) + '</span>') +
    '</button>' +
    (open ? '<div class="reasoning-body">' + esc(text) + '</div>' : '') +
  '</div>';
}

/** 联网结果入口：该条 AI 消息带 web 结果时，可重开结果页签（页签关掉后仍能回到） */
function webEntryHtml(m, isStreaming) {
  if (isStreaming || !m.web || !m.web.sources || !m.web.sources.length) return '';
  return '<div style="margin-top:8px">' +
    '<button class="btn sm" data-open-web="' + m.id + '">' + ico('globe', 12) + ' 查看搜索结果</button>' +
  '</div>';
}

/* ==================================================================
   横幅：AI 可用性（ER-05）/ 只读模式（FR-57）
   文案逐字对齐产品 i18n ob.* / ro.*；misconfigured 态双按钮（去模型管理 + 重试）
   ================================================================== */
/** 上一次渲染横幅时的状态：状态变化即重置 dismissed（对齐产品 createEffect(on(chatStatus))） */
let lastBannerStatus = null;

const CHAT_STATUS_META = {
  offline: { icon: 'wifi-off', title: '网络连接不上，AI 暂时无法理解你的话。', body: '这期间你仍可以直接在右侧页签里手动增删改日程、记事、随笔，也能搜索。网络恢复后点「重试」，或直接重发那句话。', gotoModels: false },
  misconfigured: { icon: 'key-round', title: '模型配置有问题，AI 暂时无法工作。', body: 'API Key 无效或模型 ID / 地址不对。请到模型管理检查该配置并用「测试连接」确认。这期间你仍可手动操作数据。', gotoModels: true },
  limited: { icon: 'hourglass', title: '模型服务商暂时不可用（限流或服务端错误）。', body: '稍等一两分钟后点「重试」即可。这期间你仍可以直接在右侧页签里手动增删改日程、记事、随笔，也能搜索。', gotoModels: false },
  online: null
};

function renderBanners() {
  // 离线横幅（左栏顶部）：可本会话收起；状态每次变化都重新显示（撤销上次收起，对齐产品 createEffect）
  const ob = $('#offlineBanner');
  if (S.chatStatus !== lastBannerStatus) {
    lastBannerStatus = S.chatStatus;
    ob.dataset.dismissed = '';
  }
  const meta = CHAT_STATUS_META[S.chatStatus] || null;
  if (!meta || ob.dataset.dismissed === '1') {
    ob.innerHTML = '';
  } else {
    ob.innerHTML = '<div class="offline-banner ' + S.chatStatus + '">' +
      '<span class="ob-ic">' + ico(meta.icon, 14) + '</span>' +
      '<div class="ob-tx"><div class="ob-ti">' + esc(meta.title) + '</div><div class="ob-bd">' + esc(meta.body) + '</div></div>' +
      '<div class="ob-ac">' +
        (meta.gotoModels ? '<button class="ob-btn" data-goto="models">去模型管理</button>' : '') +
        '<button class="ob-btn primary" data-retry-status="1">重试</button>' +
        '<button class="ob-x" data-dismiss-banner="1" title="收起">' + ico('x', 13) + '</button>' +
      '</div>' +
    '</div>';
  }

  // 只读横幅（右栏顶部）：不可收起（写一律被拒，必须持续可见）
  const rb = $('#readonlyBanner');
  rb.innerHTML = S.readonly
    ? '<div class="offline-banner misconfigured readonly-banner">' +
        '<span class="ob-ic">' + ico('lock', 14) + '</span>' +
        '<div class="ob-tx"><div class="ob-ti">当前为只读模式：数据由更新版本的 Knote 创建。</div>' +
        '<div class="ob-bd">数据由更新版本的 Knote 创建（格式 v' + esc(String(S.dataFormatVersion || 2)) + '），当前版本（v' + esc(APP_VERSION) + '）仅支持查看。请升级软件后再编辑。</div></div>' +
      '</div>'
    : '';
}

/* ==================================================================
   页签栏（FR-13~17）
   ================================================================== */
/** 页签图标：与产品 TabBar 的 TabIcon 同源（lucide 名） */
const TAB_ICON = {
  home: 'house', schedule: 'calendar', notes: 'notebook-pen', essays: 'pen-line',
  search: 'search', webresult: 'globe', noteedit: 'notebook-pen', essayedit: 'pen-line',
  noteread: 'file-text', essayread: 'file-text', settings: 'settings', personal: 'user',
  prefs: 'palette', models: 'puzzle', about: 'info', trash: 'trash', dict: 'type', web: 'globe'
};

function renderTabs() {
  const bar = $('#tabs');
  bar.innerHTML = S.tabs.map(t => {
    const n = countOf(t.kind);
    // FR-15：回收站为 0 不显示徽标；编辑页签不在白名单里，天然不显示
    const showBadge = n != null && !(t.kind === 'trash' && n === 0);
    const isHome = t.kind === 'home';
    return '<div class="tab' + (t.id === S.activeTabId ? ' active' : '') + (isHome ? ' pinned' : '') + '" data-tab="' + t.id + '">' +
      '<span class="ti">' + ico(TAB_ICON[t.kind] || 'file-text', 11) + '</span>' +
      '<span>' + esc(t.title || typeName(t.kind)) + '</span>' +
      (showBadge ? '<span class="n">' + n + '</span>' : '') +
      // FR-17：首页常驻不可关闭；脏标记把 × 换成圆点，悬停切回 ×
      (isHome ? '' :
        '<span class="x' + (t.dirty ? ' dirty' : '') + '" data-close-tab="' + t.id + '" title="' + (t.dirty ? '有未保存改动' : '关闭') + '">' +
          (t.dirty ? '<span class="dot"></span>' : '') +
          '<span class="xic">' + ico('x', 11) + '</span>' +
        '</span>') +
    '</div>';
  }).join('');
}

/* ==================================================================
   页签内容路由（18 个 kind）

   其中 16 个对齐产品 WorkPane.tsx / TabKind；`dict`（搜索词表）与 `web`（联网能力）
   是**原型先行**的新页签——产品目前把二者放在系统设置面板内，尚未独立成页签。
   若本方案被采纳，需同步给产品的 TabKind / WorkPane / TabBar / 四语词典加 dict、web。
   ================================================================== */
function renderPanel() {
  const host = $('#tabContent');
  const tab = activeTab();
  // FR-13：首页常驻，右栏永不空态
  const kind = tab ? tab.kind : 'home';
  let html = '';
  switch (kind) {
    case 'home':       html = homeHtml(); break;
    case 'schedule':   html = scheduleHtml(); break;
    case 'notes':      html = notesHtml(); break;
    case 'essays':     html = essaysHtml(); break;
    case 'search':     html = searchHtml(tab); break;
    case 'webresult':  html = webResultHtml(tab); break;
    case 'noteedit':   html = noteEditHtml(tab); break;
    case 'essayedit':  html = essayEditHtml(tab); break;
    case 'noteread':   html = readHtml(tab, 'notes'); break;
    case 'essayread':  html = readHtml(tab, 'essays'); break;
    case 'trash':      html = trashHtml(); break;
    case 'settings':   html = settingsHtml(); break;
    case 'personal':   html = personalHtml(); break;
    case 'prefs':      html = prefsHtml(); break;
    case 'models':     html = modelsHtml(); break;
    case 'dict':       html = dictHtml(); break;
    case 'web':        html = webHtml(); break;
    case 'about':      html = aboutHtml(); break;
    default:           html = homeHtml();
  }
  host.innerHTML = html;
  afterRenderPanel(kind, tab);
}

/** 渲染后需要焦点/滚动的面板各自处理 */
function afterRenderPanel(kind, tab) {
  if (kind === 'search') bindSearch(tab);
  if (kind === 'noteedit') bindNoteEdit(tab);
  if (kind === 'essayedit') bindEssayEdit(tab);
}

/** index.html 里的静态图标位（data-ico）：统一注入 lucide 内联 SVG */
function fillStaticIcons() {
  document.querySelectorAll('[data-ico]').forEach(el => { el.innerHTML = ico(el.dataset.ico, 12); });
}

/** 全量重绘 */
function renderAll() {
  fillStaticIcons();
  renderTop();
  renderBanners();
  renderMessages();
  renderTabs();
  renderPanel();
}

/** 数据变化后的局部重绘（列表/徽标/首页统计） */
function renderData() {
  renderTabs();
  renderPanel();
  renderTrashBadge();
}

/* ==================================================================
   日程抽屉（编辑 + 详情）：共用 .drawer 外壳，互斥打开
   ================================================================== */
const DRAWER_SLIDE_MS = 220;
/** 正在编辑抽屉里的日程 id；'new' = 新建 */
let drawerSchId = null;
/** 详情抽屉的目标 id */
let detailSchId = null;
/** 编辑抽屉的脏判定基线 */
let drawerBaseline = '';

function openSchDrawer(id) {
  detailSchId = null;
  closeDrawer('mSchView');
  drawerSchId = id == null ? 'new' : id;
  const s = id == null ? null : S.schedule.find(x => x.id === id);
  $('#sdTitle').textContent = s ? '编辑日程' : '新建日程';
  $('#sdName').value = s ? s.title : '';
  $('#sdDay').value = s ? (isIsoDay(s.day) ? s.day : todayIso()) : todayIso();
  $('#sdTime').value = s ? s.time : '09:00';
  $('#sdDetail').value = s ? (s.detail || '') : '';
  drawerBaseline = schFormSnapshot();
  openDrawer('mSchDrawer');
  setTimeout(() => $('#sdName').focus(), DRAWER_SLIDE_MS);
}

function openSchDetail(id) {
  drawerSchId = null;
  closeDrawer('mSchDrawer');
  detailSchId = id;
  renderSchDetail();
  openDrawer('mSchView');
}

function schFormSnapshot() {
  return [$('#sdName').value, $('#sdDay').value, $('#sdTime').value, $('#sdDetail').value].join('\u0001');
}

/** 编辑抽屉是否有未保存改动 */
function schDrawerDirty() {
  return drawerSchId != null && schFormSnapshot() !== drawerBaseline;
}

function renderSchDetail() {
  const body = $('#svBody'), foot = $('#svFoot');
  const r = S.schedule.find(x => x.id === detailSchId);
  if (!r) {
    body.innerHTML = '<div class="sdv-missing">这条日程已不存在（可能已被删除并移入回收站）。</div>';
    foot.innerHTML = '<button class="btn" data-close-drawer="mSchView">关闭</button>';
    return;
  }
  const dt = parseIsoDay(r.day);
  const dayLabel = dt ? fullDayLabel(dt, curLocale()) : r.day;
  const canWrite = !S.readonly && !r.locked;
  body.innerHTML =
    '<div class="sdv-title">' + (r.locked ? '<span class="lockmark" title="已锁定">' + ico('lock', 13) + '</span>' : '') + esc(r.title) + '</div>' +
    '<span class="sdv-badge' + (r.done ? ' done' : '') + '">' + (r.done ? '已完成' : '未完成') + '</span>' +
    '<div class="sdv-rows">' +
      '<div class="sdv-row"><span class="k">日期</span><span class="v">' + esc(dayLabel) + '</span></div>' +
      '<div class="sdv-row"><span class="k">时间</span><span class="v mono">' + esc(r.time) + '</span></div>' +
    '</div>' +
    '<div class="sdv-detail"><div class="k">备注</div>' +
      (r.detail
        ? '<div class="v">' + esc(r.detail) + '</div>'
        : '<div class="v nodetail">无备注</div>') +
    '</div>';
  foot.innerHTML =
    '<button class="btn" data-close-drawer="mSchView">关闭</button>' +
    '<button class="btn primary" data-detail-done="' + r.id + '"' + (canWrite ? '' : ' disabled') +
      ' title="' + (r.locked ? '已锁定，需先解锁才能标记完成' : '') + '">' +
      ico(r.done ? 'rotate-ccw' : 'check', 13) + (r.done ? '取消完成' : '完成') +
    '</button>';
}

function openDrawer(id) {
  const m = $('#' + id);
  if (!m) return;
  m.classList.add('present');
  // 下一帧再加 open，确保 transform 过渡生效
  requestAnimationFrame(() => m.classList.add('open'));
}

function closeDrawer(id) {
  const m = $('#' + id);
  if (!m) return;
  m.classList.remove('open');
  setTimeout(() => m.classList.remove('present'), DRAWER_SLIDE_MS);
}

function closeBothDrawers() {
  if (drawerSchId != null && schDrawerDirty()) {
    if (!confirm('有未保存的改动，确定关闭？')) return;
  }
  drawerSchId = null;
  detailSchId = null;
  closeDrawer('mSchDrawer');
  closeDrawer('mSchView');
}
