/* ==================================================================
   各页签面板（对齐 Electron 期 renderer/components/panels/*.tsx）

   占位约定（需求文档 NFR-03 修订）：
   Tiptap 富文本、Markdown 预览、mermaid 渲染属重型内核，原型不引入依赖，
   以 .ph（placeholder）块呈现——但**外层布局、栏宽比例、工具栏、对齐、
   滚动行为与产品一致**，以便逐条点验 FR 的界面结构。
   ================================================================== */

/* ==================================================================
   首页仪表盘（HomePanel.tsx，FR-13）
   ================================================================== */
/** 首页视图状态：展示月 + 选中日（ISO）。不进 S，属纯视图态 */
let homeViewMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let homeSelDay = todayIso();

/** 功能入口（10 项，对齐产品 ENTRIES 与 home.entry.* 文案；dict 为原型先行项） */
const HOME_ENTRIES = [
  { kind: 'schedule', icon: 'calendar', title: '日程', desc: '查看与管理日程' },
  { kind: 'notes', icon: 'notebook-pen', title: '记事', desc: '碎片与知识点' },
  { kind: 'essays', icon: 'pen-line', title: '随笔', desc: '长文与想法' },
  { kind: 'search', icon: 'search', title: '搜索', desc: '全库语义检索' },
  { kind: 'dict', icon: 'type', title: '搜索词表', desc: '专有名词与新词' },
  { kind: 'models', icon: 'puzzle', title: '模型管理', desc: '接口与协议' },
  { kind: 'prefs', icon: 'palette', title: '偏好设置', desc: '主题与外观' },
  { kind: 'personal', icon: 'user', title: '个人信息', desc: '昵称与头像' },
  { kind: 'settings', icon: 'settings', title: '系统设置', desc: '数据目录与诊断' },
  { kind: 'trash', icon: 'trash', title: '回收站', desc: '恢复已删除的条目' }
];

const HOME_CMDS = [
  '看看我的日程',
  '明天下午3点跟老王开会',
  '记一下今天读完了第三章',
  '搜索 Tauri'
];

function greeting() {
  const h = new Date().getHours();
  if (h < 6) return '夜深了';
  if (h < 12) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}

function homeHtml() {
  const loc = curLocale();
  const today = todayIso();
  const byDay = scheduleByDay();
  const cells = calCells(homeViewMonth);
  const overdue = overdueCount();
  const selItems = scheduleOfDay(homeSelDay);
  const selDate = parseIsoDay(homeSelDay);
  const selBase = selDate ? monthDay(selDate, loc) : homeSelDay;
  const selRel = relDay(homeSelDay, today, loc);
  const selLabel = selRel === selBase ? selBase : selBase + ' · ' + selRel;
  const name = (S.profile.name || '').trim();
  const head = name ? greeting() + '，' + esc(name) : greeting();

  const wd = [0,1,2,3,4,5,6].map(i =>
    '<span>' + esc(weekdayNarrow(new Date(2024, 0, 7 + i), loc)) + '</span>'
  ).join('');

  const grid = cells.map(c => {
    const items = byDay.get(c.iso) || [];
    const dots = items.slice(0, 3).map(s =>
      '<i class="dot' + (s.done ? ' done' : (isIsoDay(s.day) && s.day < today ? ' late' : '')) + '"></i>'
    ).join('');
    return '<div class="cal-d' + (c.inMonth ? '' : ' out') + (c.isToday ? ' today' : '') +
      (c.iso === homeSelDay ? ' sel' : '') + '" data-cal-day="' + c.iso + '" data-cal-inmonth="' + (c.inMonth ? '1' : '0') + '">' +
      '<span class="num">' + c.num + '</span><span class="dots">' + dots + '</span></div>';
  }).join('');

  const agenda = selItems.length
    ? selItems.map(s => schRowHtml(s, true)).join('')
    : '<div class="hc-empty">这天没有日程</div>';

  const convs = recentConversations(5);
  const convHtml = convs.length
    ? convs.map(c =>
        '<div class="hc-conv' + (c.id === S.currentConvId ? ' cur' : '') + '" data-open-conv="' + c.id + '">' +
          '<div class="t">' + esc(convTitle(c)) + '</div>' +
          '<div class="m">' + fullStamp(c.updatedAt) + ' · ' + convMsgCount(c) + ' 条消息</div>' +
        '</div>').join('')
    : '<div class="hc-empty">还没有对话</div>';

  return '<div class="home">' +
    '<div class="home-head">' +
      '<div><h2>' + head + '</h2><div class="desc">' + esc(fullDayLabel(new Date(), loc)) + '</div></div>' +
      (overdue > 0
        ? '<div class="home-warn" data-goto="schedule">' + ico('triangle-alert', 13) + ' ' + overdue + ' 条日程已过期</div>'
        : '') +
    '</div>' +
    '<div class="home-grid">' +
      /* 左列：日历 + 最近对话 */
      '<div class="home-col">' +
        '<section class="home-card">' +
          '<div class="hc-head">' +
            '<span class="hc-t">' + ico('calendar', 13) + ' ' + esc(monthLabel(homeViewMonth, loc)) + '</span>' +
            '<span class="hc-nav">' +
              '<button data-cal-nav="-1" title="上个月">' + ico('chevron-left', 13) + '</button>' +
              '<button data-cal-today="1" title="回到今天">' + ico('house', 13) + '</button>' +
              '<button data-cal-nav="1" title="下个月">' + ico('chevron-right', 13) + '</button>' +
              '<span class="hc-more" data-goto="schedule">全部</span>' +
            '</span>' +
          '</div>' +
          '<div class="cal"><div class="cal-wd">' + wd + '</div><div class="cal-grid">' + grid + '</div></div>' +
          '<div class="cal-day"><div class="cal-day-h">' + esc(selLabel) + '</div>' + agenda + '</div>' +
        '</section>' +
        '<section class="home-card">' +
          '<div class="hc-head"><span class="hc-t">' + ico('message-circle', 13) + ' 最近对话</span></div>' +
          convHtml +
        '</section>' +
      '</div>' +
      /* 右列：功能入口 + 数据概览 + 示例指令 */
      '<div class="home-col">' +
        '<section class="home-card">' +
          '<div class="hc-head"><span class="hc-t">' + ico('puzzle', 13) + ' 功能入口</span></div>' +
          '<div class="home-entries">' + HOME_ENTRIES.map(e =>
            '<div class="he" data-goto="' + e.kind + '">' +
              '<span class="he-i">' + ico(e.icon, 14) + '</span>' +
              '<span class="he-b"><span class="t">' + e.title + '</span><span class="d">' + e.desc + '</span></span>' +
            '</div>').join('') + '</div>' +
        '</section>' +
        '<section class="home-card">' +
          '<div class="hc-head"><span class="hc-t">' + ico('notebook-pen', 13) + ' 数据概览</span></div>' +
          '<div class="home-stats">' +
            '<div class="hs" data-goto="schedule"><div class="v">' + S.schedule.length + '</div><div class="k">日程</div></div>' +
            '<div class="hs" data-goto="notes"><div class="v">' + S.notes.length + '</div><div class="k">记事</div></div>' +
            '<div class="hs" data-goto="essays"><div class="v">' + S.essays.length + '</div><div class="k">随笔</div></div>' +
          '</div>' +
        '</section>' +
        '<section class="home-card">' +
          '<div class="hc-head"><span class="hc-t">' + ico('pen-line', 13) + ' 试试说</span></div>' +
          '<div class="home-cmds">' + HOME_CMDS.map(c =>
            '<div class="cmd2" data-cmd="' + esc(c) + '">' + esc(c) + '</div>').join('') + '</div>' +
        '</section>' +
      '</div>' +
    '</div>' +
  '</div>';
}

/* ==================================================================
   通用：列表/卡片视图切换（ViewToggle.tsx，三个列表页共用）
   ================================================================== */
function viewToggleHtml(kind) {
  const mode = S.views[kind] || 'list';
  return '<span class="view-toggle">' +
    '<button class="' + (mode === 'list' ? 'on' : '') + '" data-view="' + kind + ':list" title="列表模式">' + ico('list', 11) + '</button>' +
    '<button class="' + (mode === 'card' ? 'on' : '') + '" data-view="' + kind + ':card" title="卡片模式">' + ico('layout-grid', 11) + '</button>' +
  '</span>';
}

/** 页头：标题 + 计数 + 视图切换 + 新建按钮（只读模式下新建禁用）
 *  kind 传 null 表示该面板无「新建」动作（如回收站），不渲染按钮 */
function panelHeadHtml(icon, title, countText, kind, newLabel, opts) {
  const noToggle = opts && opts.noToggle;
  return '<div class="panel-head ph-row">' +
    '<div><h2>' + ico(icon, 15) + ' ' + esc(title) + '</h2>' +
      '<div class="desc">' + esc(countText) + (noToggle ? '' : viewToggleHtml(kind)) + '</div></div>' +
    (kind == null ? '' :
      '<button class="btn primary" data-new="' + kind + '"' + (S.readonly ? ' disabled' : '') + '>' +
        ico('plus', 13) + ' ' + esc(newLabel || '新建') + '</button>') +
  '</div>';
}

/* ==================================================================
   日程（SchedulePanel.tsx）：按 ISO 分组，过期组置前并加样式
   ================================================================== */
function groupOrder(day) { return isIsoDay(day) ? day : 'zzzz-zz-zz'; }

function schRowHtml(s, inHome) {
  const locked = !!s.locked;
  const dis = (locked || S.readonly) ? ' disabled' : '';
  return '<div class="sch obj' + (s.done ? ' done' : '') + (locked ? ' locked' : '') + '" data-sch="' + s.id + '">' +
    '<div class="tl"><div class="hh">' + esc(s.time) + '</div><div class="dd">' + (inHome ? esc(relDay(s.day, todayIso(), curLocale())) : esc(s.day)) + '</div></div>' +
    '<div class="bd">' +
      '<div class="ti clickable" data-sch-view="' + s.id + '" title="查看详情">' +
        (locked ? '<span class="lockmark" title="已锁定">' + ico('lock', 11) + '</span>' : '') + esc(s.title) +
      '</div>' +
      (s.detail ? '<div class="de">' + esc(s.detail) + '</div>' : '') +
    '</div>' +
    '<div class="oa">' +
      // 查看详情：CRUD 的 R，永远可用（锁定/只读都能看，不禁用）
      '<button data-sch-view="' + s.id + '" title="查看详情">' + ico('eye', 12) + '</button>' +
      '<button class="' + (locked ? 'lockbtn on' : 'lockbtn') + '" data-sch-lock="' + s.id + '"' + (S.readonly ? ' disabled' : '') +
        ' title="' + (locked ? '已锁定 · 点击解锁' : '锁定（防止误改误删）') + '">' + ico(locked ? 'lock-open' : 'lock', 12) + '</button>' +
      '<button data-sch-done="' + s.id + '"' + dis + ' title="' + (locked ? '已锁定，需先解锁才能标记完成' : (s.done ? '取消完成' : '完成')) + '">' +
        ico(s.done ? 'rotate-ccw' : 'check', 12) + '</button>' +
      '<button data-sch-edit="' + s.id + '"' + dis + ' title="' + (locked ? '已锁定，需先解锁才能编辑' : '编辑') + '">' + ico('pencil', 12) + '</button>' +
      '<button class="del" data-sch-del="' + s.id + '"' + dis + ' title="' + (locked ? '已锁定，需先解锁才能删除' : '删除') + '">' + ico('trash', 12) + '</button>' +
    '</div>' +
  '</div>';
}

function scheduleHtml() {
  const today = todayIso();
  const map = new Map();
  S.schedule.forEach(s => {
    const arr = map.get(s.day) || [];
    arr.push(s);
    map.set(s.day, arr);
  });
  const keys = Array.from(map.keys()).sort((a, b) => groupOrder(a).localeCompare(groupOrder(b)));
  const card = (S.views.schedule || 'list') === 'card';
  let body;
  if (!keys.length) {
    body = '<div class="empty"><div class="ic">' + ico('calendar', 26) + '</div>暂无日程</div>';
  } else {
    body = keys.map(k => {
      const overdue = isIsoDay(k) && k < today;
      const items = map.get(k).sort((a, b) => a.time.localeCompare(b.time));
      return '<div class="day-group' + (overdue ? ' overdue' : '') + '">' +
        '<div class="dh">' + esc(relDay(k, today, curLocale())) + '</div>' +
        '<div class="' + (card ? 'sch-grid' : 'sch-list') + '">' + items.map(s => schRowHtml(s, false)).join('') + '</div>' +
      '</div>';
    }).join('');
  }
  return panelHeadHtml('calendar', '日程', '共 ' + S.schedule.length + ' 条', 'schedule') + body;
}

/* ==================================================================
   记事 / 随笔列表（NotesPanel.tsx / EssaysPanel.tsx）
   ================================================================== */
/** 列表行共用的悬停操作区：查看 / 锁定 / 编辑 / 删除 */
function objActionsHtml(kind, id, locked) {
  const dis = (locked || S.readonly) ? ' disabled' : '';
  const readKind = kind === 'notes' ? 'noteread' : 'essayread';
  const editKind = kind === 'notes' ? 'noteedit' : 'essayedit';
  return '<div class="oa">' +
    '<button data-open-read="' + readKind + ':' + id + '" title="阅读">' + ico('eye', 12) + '</button>' +
    '<button class="' + (locked ? 'lockbtn on' : 'lockbtn') + '" data-obj-lock="' + kind + ':' + id + '"' + (S.readonly ? ' disabled' : '') +
      ' title="' + (locked ? '已锁定 · 点击解锁' : '锁定（防止误改误删）') + '">' + ico(locked ? 'lock-open' : 'lock', 12) + '</button>' +
    '<button data-open-edit="' + editKind + ':' + id + '"' + dis + ' title="' + (locked ? '已锁定，需先解锁才能编辑' : '编辑') + '">' + ico('pencil', 12) + '</button>' +
    '<button class="del" data-obj-del="' + kind + ':' + id + '"' + dis + ' title="' + (locked ? '已锁定，需先解锁才能删除' : '删除') + '">' + ico('trash', 12) + '</button>' +
  '</div>';
}

function notesHtml() {
  const card = (S.views.notes || 'card') === 'card';
  let body;
  if (!S.notes.length) {
    body = '<div class="empty"><div class="ic">' + ico('notebook-pen', 26) + '</div>暂无记事</div>';
  } else {
    // 列表模式复用同一 .note 卡片结构，仅容器换 .note-list（对齐产品 NotesPanel）
    const one = n =>
      '<div class="note obj' + (n.locked ? ' locked' : '') + '">' +
        '<div class="ti clickable" title="阅读" data-open-read="noteread:' + n.id + '">' +
          (n.locked ? '<span class="lockmark" title="已锁定">' + ico('lock', 11) + '</span>' : '') + esc(n.title) + '</div>' +
        '<div class="co">' + esc(mdToText(n.content)) + '</div>' +
        '<div class="ft">' + esc(fullStamp(n.updated)) + '</div>' +
        objActionsHtml('notes', n.id, n.locked) +
      '</div>';
    body = card
      ? '<div class="note-grid">' + S.notes.map(one).join('') + '</div>'
      : '<div class="note-list">' + S.notes.map(one).join('') + '</div>';
  }
  return panelHeadHtml('notebook-pen', '记事', '共 ' + S.notes.length + ' 条', 'notes') + body;
}

function essaysHtml() {
  const card = (S.views.essays || 'card') === 'card';
  let body;
  if (!S.essays.length) {
    body = '<div class="empty"><div class="ic">' + ico('pen-line', 26) + '</div>暂无随笔</div>';
  } else {
    // 随笔卡片整行宽、摘要 300 字（.essay + .bo，对齐产品 EssaysPanel）
    const one = e =>
      '<div class="essay obj' + (e.locked ? ' locked' : '') + '">' +
        '<div class="ti clickable" title="阅读" data-open-read="essayread:' + e.id + '">' +
          (e.locked ? '<span class="lockmark" title="已锁定">' + ico('lock', 11) + '</span>' : '') + esc(e.title) + '</div>' +
        '<div class="bo">' + esc(mdToText(e.body, 300)) + '</div>' +
        '<div class="ft">' + esc(fullStamp(e.updated)) + '</div>' +
        objActionsHtml('essays', e.id, e.locked) +
      '</div>';
    body = card
      ? '<div class="essay-grid">' + S.essays.map(one).join('') + '</div>'
      : '<div class="essay-list">' + S.essays.map(one).join('') + '</div>';
  }
  return panelHeadHtml('pen-line', '随笔', '共 ' + S.essays.length + ' 篇', 'essays') + body;
}

/**
 * Markdown → 纯文本摘要（对齐产品 mdToText）。
 * 只剥语法标记，不做渲染——渲染属重型内核，见 NFR-03 修订。
 */
function mdToText(md, limit) {
  const s = String(md || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~`>]/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*[-+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  return limit ? s.slice(0, limit) : s;
}

/* ==================================================================
   编辑器占位（NoteEditPanel.tsx / EssayEditPanel.tsx）

   **布局保真**：外框 .editor、页头 .editor-head（标题输入 + 动作按钮）、
   记事双栏 .editor-split（grid 1fr 1fr，左源码右预览）、随笔单栏 .editor-body
   （不限宽不居中）、工具栏 .rt-bar 位置与产品一致；只有内核渲染区是占位。
   ================================================================== */

/** 记事编辑：左 Markdown 源码 / 右预览（预览为占位） */
function noteEditHtml(tab) {
  const id = tabItemId(tab);
  const n = id == null ? null : S.notes.find(x => x.id === id);
  const isNew = !n;
  const draft = (isNew && tab.draft) || {};
  const title = n ? n.title : (draft.title || '');
  const content = n ? n.content : (draft.body || '');
  const ro = S.readonly || (n && n.locked);
  return '<div class="editor">' +
    '<div class="editor-head">' +
      '<input class="editor-title" id="edTitle" value="' + esc(title) + '" placeholder="无标题"' + (ro ? ' readonly' : '') + '>' +
      '<div class="editor-acts">' +
        '<button class="btn sm narrow-only" data-ed-pane="1">' + ico('minimize-2', 12) + ' 预览</button>' +
        '<button class="btn primary" id="btnEdSave"' + (S.readonly ? ' disabled' : '') + '>' + ico('save', 12) + ' 保存</button>' +
      '</div>' +
    '</div>' +
    staleBarHtml(tab) +
    '<div class="editor-split">' +
      '<div class="editor-src">' +
        '<textarea id="edBody" placeholder="支持 Markdown；```mermaid 代码块会渲染成图表"' + (ro ? ' readonly' : '') + '>' + esc(content) + '</textarea>' +
      '</div>' +
      '<div class="editor-preview">' +
        phBlock('此处使用 Markdown 预览（Tiptap 只读实例 + mermaid 渲染）',
          '产品中此栏由 @tiptap/markdown 把左侧源码实时渲染为富文本，250ms 防抖；' +
          '```mermaid 块由 mermaid 以 securityLevel:"strict" 渲染为图表。' +
          '原型不引入这两项依赖，故以占位呈现——栏宽为 1:1 等分、独立滚动、内边距与产品一致。') +
      '</div>' +
    '</div>' +
  '</div>';
}

/** 随笔编辑：单栏富文本 + 工具栏（内核为占位，工具栏按产品项排布） */
function essayEditHtml(tab) {
  const id = tabItemId(tab);
  const e = id == null ? null : S.essays.find(x => x.id === id);
  const isNew = !e;
  const draft = (isNew && tab.draft) || {};
  const title = e ? e.title : (draft.title || '');
  const ro = S.readonly || (e && e.locked);
  // 工具栏项与 title 逐字对齐产品 Toolbar.tsx / editor.tb.*；
  // 表格操作组在产品是「光标在表格内才浮现」，原型无选区概念，故常驻末尾并加分隔
  const RT_BUTTONS = [
    ['bold', '加粗'], ['italic', '斜体'], ['underline', '下划线'], ['strikethrough', '删除线'],
    ['highlighter', '高亮'], ['|'], ['heading-1', '一级标题'], ['heading-2', '二级标题'], ['heading-3', '三级标题'],
    ['|'], ['list', '无序列表'], ['list-ordered', '有序列表'], ['list-todo', '任务列表'],
    ['|'], ['quote', '引用'], ['code', '代码块'], ['minus', '分隔线'], ['table', '插入表格'], ['link', '链接'],
    ['|'], ['rows-3', '在下方插入行'], ['columns-3', '在右侧插入列'], ['x', '删除本行'], ['minus', '删除本列'], ['trash', '删除表格']
  ];
  const bar = RT_BUTTONS.map(b =>
    b.length === 1 ? '<span class="rt-sep"></span>'
                  : '<button class="rt-b" title="' + b[1] + '"' + (ro ? ' disabled' : '') + '>' + ico(b[0], 13) + '</button>'
  ).join('');
  return '<div class="editor">' +
    '<div class="editor-head">' +
      '<input class="editor-title" id="edTitle" value="' + esc(title) + '" placeholder="无标题"' + (ro ? ' readonly' : '') + '>' +
      '<div class="editor-acts">' +
        '<button class="btn primary" id="btnEdSave"' + (S.readonly ? ' disabled' : '') + '>' + ico('save', 12) + ' 保存</button>' +
      '</div>' +
    '</div>' +
    staleBarHtml(tab) +
    '<div class="rt-bar">' + bar + '</div>' +
    '<div class="editor-body">' +
      phBlock('此处使用富文本编辑器（Tiptap WYSIWYG）',
        '产品中此区是可编辑的 Tiptap 实例：上方工具栏的每一项都直接作用于选区，' +
        'Ctrl+点击链接走系统浏览器，正文以 Markdown 落盘（getMarkdown）。' +
        '原型不引入 Tiptap，故以占位呈现——正文区不限宽、不居中、独立滚动，与产品一致。' +
        '下方文本框编辑的是同一份内容的 Markdown 源码（即产品的落盘形态），保存后生效。') +
      '<div class="rt-src-hint">Markdown 源码（产品的落盘形态，可直接编辑）</div>' +
      '<textarea class="rt-src" id="edBody" placeholder="用 Markdown 写…"' + (ro ? ' readonly' : '') + '>' +
        esc(e ? e.body : (draft.body || '')) + '</textarea>' +
    '</div>' +
  '</div>';
}

/** 陈旧检测横幅（NoteEditPanel.tsx L205-219）：文件被外部改动时提示重载 */
function staleBarHtml(tab) {
  if (!tab || !tab.stale) return '';
  const what = tab.kind === 'essayedit' ? '随笔' : '记事';
  return '<div class="editor-stale" id="edStaleBar">' + ico('triangle-alert', 13) +
      '<span>这条' + what + '在你编辑期间被改动过，继续保存会覆盖对方的修改。</span>' +
      '<button class="btn sm" data-ed-reload="1">重新载入</button>' +
      '<button class="btn sm danger" data-ed-ignore="1">覆盖保存</button>' +
    '</div>';
}

/** 占位块：重型内核的统一呈现（NFR-03 修订允许） */
function phBlock(title, detail) {
  return '<div class="ph">' +
    '<div class="ph-i">' + ico('puzzle', 22) + '</div>' +
    '<div class="ph-t">' + esc(title) + '</div>' +
    '<div class="ph-d">' + esc(detail) + '</div>' +
  '</div>';
}

/** 编辑器绑定：脏标记（FR-17）+ Ctrl+S */
function bindNoteEdit(tab) { bindEditorCommon(tab, '#edBody'); }
function bindEssayEdit(tab) { bindEditorCommon(tab, '#edBody'); }

function bindEditorCommon(tab, bodySel) {
  const titleEl = $('#edTitle');
  if (!titleEl) return;
  const mark = () => {
    if (!tab || tab.id === HOME_TAB.id) return;
    if (tab.dirty !== true) { tab.dirty = true; renderTabs(); }
  };
  titleEl.addEventListener('input', mark);
  if (bodySel) {
    const b = $(bodySel);
    if (b) {
      b.addEventListener('input', mark);
      // Tab 键缩进 2 空格（对齐 NoteEditPanel）
      b.addEventListener('keydown', ev => {
        if (ev.key === 'Tab') {
          ev.preventDefault();
          if (S.readonly) return; // 只读下 Tab 不改内容（对齐产品 !ro() 守卫）
          const s = b.selectionStart, e = b.selectionEnd;
          b.value = b.value.slice(0, s) + '  ' + b.value.slice(e);
          b.selectionStart = b.selectionEnd = s + 2;
          mark();
        }
      });
    }
  }
  // Ctrl+S 保存由 ui.js 的全局 keydown 统一处理（避免覆盖 Escape 等其他快捷键）
}

/* ==================================================================
   阅读页签（ReadPanel.tsx，CRUD 的 R）：只读渲染，锁定/只读态都能看
   ================================================================== */
function readHtml(tab, kind) {
  const id = tabItemId(tab);
  const o = id == null ? null : findObject(kind, id);
  const isNote = kind === 'notes';
  // 缺失态：头部仍在，正文区叠空态（对齐产品 ReadPanel 的常驻容器 + Show 叠加）
  if (!o) {
    return '<div class="editor">' +
      '<div class="editor-head">' +
        '<div class="read-title"><span class="rt-ic">' + ico(isNote ? 'notebook-pen' : 'pen-line', 15) + '</span>' +
        '<span class="rt-tx">无标题</span></div>' +
        '<div class="read-meta"></div>' +
      '</div>' +
      '<div class="editor-body read-body"><div class="empty"><div class="ic">' + ico(isNote ? 'notebook-pen' : 'pen-line', 26) + '</div>这条内容已不存在（可能已被删除并移入回收站）。</div></div>' +
    '</div>';
  }
  const body = isNote ? o.content : o.body;
  return '<div class="editor">' +
    '<div class="editor-head">' +
      '<div class="read-title">' +
        '<span class="rt-ic">' + ico(isNote ? 'notebook-pen' : 'pen-line', 15) + '</span>' +
        '<span class="rt-tx">' + (o.locked ? '<span class="lockmark" title="已锁定">' + ico('lock', 12) + '</span>' : '') + (esc(o.title) || '无标题') + '</span>' +
      '</div>' +
      '<div class="read-meta"><span>' + esc(fullStamp(o.updated)) + '</span></div>' +
    '</div>' +
    '<div class="editor-body read-body">' +
      phBlock(isNote ? '此处使用 Markdown 渲染（Tiptap 只读实例）' : '此处使用富文本渲染（Tiptap 只读实例）',
        '产品把正文按 Markdown 渲染为排版后的富文本（标题、列表、表格、代码块、mermaid 图表）。' +
        '原型不引入渲染依赖，下方直接展示原始 Markdown 源码——内容与产品完全一致，只是未排版。') +
      '<pre class="rt-src">' + esc(body || '') + '</pre>' +
    '</div>' +
  '</div>';
}

/* ==================================================================
   回收站（TrashPanel.tsx，FR-62）：恢复 / 彻底删除 / 清空
   ================================================================== */
function trashHtml() {
  // 清空按钮恒在（空态/只读 disabled），class 对齐产品 danger-fill
  const bar = '<div class="trash-bar">' +
    '<span class="hint">删除的条目会保留在这里，可恢复或彻底删除。本软件不会自动清理。</span>' +
    '<button class="btn danger-fill" data-trash-clear="1"' +
      ((S.readonly || !S.trash.length) ? ' disabled' : '') +
      ' title="' + (S.readonly ? '只读模式下不可修改回收站' : '清空回收站') + '">清空回收站</button>' +
  '</div>';
  if (!S.trash.length) {
    return panelHeadHtml('trash', '回收站', '共 0 条', null, null, { noToggle: true }) +
      bar + '<div class="empty"><div class="ic">' + ico('trash', 26) + '</div>回收站是空的</div>';
  }
  const list = S.trash.map(x => {
    const title = trashTitle(x);
    return '<div class="trash-item obj">' +
      '<span class="ki">' + ico(x.kind === 'schedule' ? 'calendar' : x.kind === 'notes' ? 'notebook-pen' : x.kind === 'essays' ? 'pen-line' : 'message-circle', 15) + '</span>' +
      '<div class="bd">' +
        '<div class="ti">' + (title == null ? '（无法读取）' : esc(title)) + '</div>' +
        '<div class="m">' + esc(typeName(x.kind)) + ' · ' + esc(fullStamp(x.deletedAt)) + '</div>' +
      '</div>' +
      '<div class="oa">' +
        '<button class="tr-act" data-trash-restore="' + x.kind + ':' + x.id + '"' + (S.readonly ? ' disabled' : '') +
          ' title="' + (S.readonly ? '只读模式下不可恢复' : '恢复') + '">' + ico('rotate-ccw', 12) + ' 恢复</button>' +
        '<button class="tr-act del" data-trash-purge="' + x.kind + ':' + x.id + '"' + (S.readonly ? ' disabled' : '') +
          ' title="' + (S.readonly ? '只读模式下不可删除' : '彻底删除') + '">彻底删除</button>' +
      '</div>' +
    '</div>';
  }).join('');
  return '<div class="panel-head ph-row"><div><h2>' + ico('trash', 15) + ' 回收站</h2>' +
      '<div class="desc">共 ' + S.trash.length + ' 条</div></div></div>' +
    bar + '<div class="trash-list">' + list + '</div>';
}

/* ==================================================================
   搜索（SearchPanel.tsx，FR-21）：显式触发 / 分页 / 分类计数 / 耗时 / 命中可点
   ================================================================== */
/** 搜索视图态：结果、耗时、当前页。不进 S（属查询结果，非用户数据） */
let searchState = { hits: [], ms: 0, page: 0, terms: [], expanded: false, ran: false };
const SEARCH_PAGE = 10;

function searchHtml(tab) {
  const q = (tab && tab.query) || '';
  const st = searchState;
  const kindCount = { schedule: 0, notes: 0, essays: 0 };
  st.hits.forEach(h => { if (kindCount[h.kind] != null) kindCount[h.kind]++; });
  const pages = Math.max(1, Math.ceil(st.hits.length / SEARCH_PAGE));
  const page = Math.min(st.page, pages - 1);
  const shown = st.hits.slice(page * SEARCH_PAGE, (page + 1) * SEARCH_PAGE);

  let body;
  if (!st.ran) {
    body = '<div class="empty"><div class="ic">' + ico('search', 26) + '</div>输入关键词开始检索</div>';
  } else if (!st.hits.length) {
    body = '<div class="empty"><div class="ic">' + ico('search', 26) + '</div>没有匹配「' + esc(q) + '」的内容</div>';
  } else {
    body = shown.map(h =>
      '<div class="hit clickable" role="button" tabindex="0" data-hit-open="' + h.kind + ':' + h.id + '" title="' + (h.kind === 'schedule' ? '查看详情' : '阅读') + '">' +
        '<span class="kind">' + esc(typeName(h.kind)) + '</span>' +
        '<div class="bd">' +
          '<div class="ti">' + hlMany(h.title, st.terms) +
            (h.locked ? '<span class="lockmark">' + ico('lock', 10) + '</span>' : '') + '</div>' +
          (h.sn ? '<div class="sn">' + hlMany(h.sn.slice(0, 160), st.terms) + '</div>' : '') +
        '</div>' +
        '<span class="go">' + ico('eye', 13) + '</span>' +
      '</div>').join('');
  }

  // 统计与分页独立成常驻行（min-height 防跳，对齐产品 .searchstats）
  const stats = '<div class="searchstats">' +
    '<span class="stats">' +
      (st.ran && st.hits.length
        ? st.hits.length + ' 条命中 · 记事 ' + kindCount.notes + ' 日程 ' + kindCount.schedule + ' 随笔 ' + kindCount.essays
        : '') +
    '</span>' +
    (st.ran && st.hits.length && pages > 1
      ? '<span class="pager">' +
          '<button class="pg" data-page="-1" title="上一页"' + (page === 0 ? ' disabled' : '') + '>' + ico('chevron-left', 12) + '</button>' +
          '<span class="pginfo">第 ' + (page + 1) + ' / ' + pages + ' 页</span>' +
          '<button class="pg" data-page="1" title="下一页"' + (page >= pages - 1 ? ' disabled' : '') + '>' + ico('chevron-right', 12) + '</button>' +
        '</span>'
      : '') +
    '</div>';

  return '<div class="panel-head ph-row">' +
      '<div><h2>' + ico('search', 15) + ' 搜索</h2>' +
        '<div class="desc">跨日程 / 记事 / 随笔全文检索</div></div>' +
      // 词表入口放在搜索页头：用户正是在「结果排序怪 / 专有名词没整词高亮」的这一刻需要它
      '<button class="btn" data-goto="dict" title="管理专有名词与新词">' + ico('type', 12) + ' 搜索词表</button>' +
    '</div>' +
    '<div class="searchbar">' +
      '<input id="searchInput" value="' + esc(q) + '" placeholder="搜索标题与正文">' +
      '<button class="btn" id="btnSearch"' + (q ? '' : ' disabled') + '>' + ico('search', 12) + ' 搜索</button>' +
    '</div>' + stats + body;
}

function bindSearch(tab) {
  const inp = $('#searchInput');
  if (!inp) return;
  inp.focus();
  const syncBtn = () => {
    const b = $('#btnSearch');
    if (b) b.disabled = !inp.value.trim();
    if (tab) tab.query = inp.value;
  };
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); runSearch(); }
  });
  // 同步输入到页签 query（FR-16：不同关键词开不同页签）与按钮禁用态
  inp.addEventListener('input', syncBtn);
}

/**
 * 执行检索。
 *
 * 产品走 FTS5 trigram + bm25 排序 + 语义扩展（LLM 生成同义词）；
 * 原型不引入这些，用本地子串匹配复现**交互形状**：显式触发、耗时、分类计数、
 * 分页、命中可点开详情/阅读页签、语义标记。
 */
function runSearch() {
  const inp = $('#searchInput');
  const q = inp ? inp.value.trim() : '';
  const tab = activeTab();
  if (tab) { tab.query = q; tab.title = q ? '搜索：' + q : '搜索'; }
  if (!q) { renderPanel(); return; } // 空查询不执行（对齐产品：按钮 disabled + 直接 return）
  const t0 = performance.now();
  searchState.hits = q ? searchHits(q) : [];
  searchState.ms = Math.round((performance.now() - t0) * 10) / 10;
  searchState.page = 0;
  searchState.terms = q ? q.split(/\s+/).filter(Boolean) : [];
  searchState.expanded = false;
  searchState.ran = true;
  save();
  renderTabs();
  renderPanel();
}

/** 本地全文检索（含锁定标记；不检索回收站，对齐 FR-21） */
function searchHits(q) {
  const kw = q.trim().toLowerCase();
  if (!kw) return [];
  const words = kw.split(/\s+/).filter(Boolean);
  const hit = hay => words.every(w => String(hay).toLowerCase().includes(w));
  const out = [];
  S.schedule.forEach(s => {
    if (hit(s.title + ' ' + (s.detail || '') + ' ' + s.day + ' ' + s.time)) {
      out.push({ kind: 'schedule', id: s.id, locked: !!s.locked, title: relDay(s.day, todayIso(), curLocale()) + ' ' + s.time + ' · ' + s.title, sn: s.detail || '' });
    }
  });
  S.notes.forEach(n => {
    if (hit(n.title + ' ' + n.content)) out.push({ kind: 'notes', id: n.id, locked: !!n.locked, title: n.title, sn: mdToText(n.content) });
  });
  S.essays.forEach(e => {
    if (hit(e.title + ' ' + e.body)) out.push({ kind: 'essays', id: e.id, locked: !!e.locked, title: e.title, sn: mdToText(e.body) });
  });
  return out;
}

/** 多词高亮（产品按 terms 数组逐个高亮） */
function hlMany(text, terms) {
  let out = esc(text);
  (terms || []).forEach(w => {
    if (!w) return;
    const re = new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
    out = out.replace(re, '<mark>$1</mark>');
  });
  return out;
}

/** 单关键词高亮（兼容旧调用） */
function hl(text, q) { return hlMany(text, [q]); }

/* ==================================================================
   联网搜索结果（WebResultPanel.tsx，FR-63）
   ================================================================== */
function webResultHtml(tab) {
  const w = tab && tab.web;
  if (!w || !w.sources || !w.sources.length) {
    return '<div class="page wide"><div class="empty"><div class="ic">' + ico('globe', 26) + '</div>' +
      '这条消息没有可显示的搜索结果</div></div>';
  }
  const digest = w.digest || '';
  const srcs = w.sources.map((s, i) =>
    '<div class="hit wr-src" style="align-items:flex-start">' +
      '<span class="kind">' + (i + 1) + '</span>' +
      '<div class="bd">' +
        '<div class="ti">' + esc(s.title) + '</div>' +
        '<div class="sn" style="color:var(--text-dim);font-size:12px">' + esc(s.site) + (s.date ? ' · ' + esc(s.date) : '') + '</div>' +
        '<div class="wr-acts">' +
          '<button class="btn sm" data-wr-toggle="' + i + '">' + ico('chevron-down', 11) + ' <span class="wr-tl">展开摘录</span></button>' +
          '<button class="btn sm" data-wr-open="' + i + '" title="打开原文">' + ico('external-link', 11) + ' 打开原文</button>' +
        '</div>' +
        '<div class="wr-body" data-wr-body="' + i + '" style="display:none">' + esc(s.content || s.snippet) + '</div>' +
      '</div>' +
    '</div>').join('');
  return '<div class="page wide">' +
    '<div class="panel-head"><h2>' + ico('globe', 15) + ' 搜索结果：' + esc(w.query) + '</h2>' +
      '<div class="desc">' + esc(w.query) + ' · ' + esc(w.provider) + ' · ' + esc(fullStamp(w.at)) + '</div></div>' +
    '<div class="fsec">整理稿</div>' +
    '<div class="wr-digest">' + esc(digest).replace(/\[(\d+)\]/g, '<sup class="web-ref" data-wr-jump="$1" title="打开原文">[$1]</sup>') +
    '</div>' +
    '<div class="fsec">来源（' + w.sources.length + '）</div>' + srcs +
    '<div class="wr-save">' +
      '<button class="btn" data-wr-save="notes">' + ico('notebook-pen', 12) + ' 存为记事</button>' +
      '<button class="btn" data-wr-save="essays">' + ico('pen-line', 12) + ' 存为随笔</button>' +
    '</div>' +
  '</div>';
}

/* ==================================================================
   搜索词表（独立页签）

   从系统设置里搬出来单独成页签：它不是「系统配置」，而是**搜索行为**配置，
   且用户需要它的时机是在搜索面板里发现结果排序怪、专有名词没整词高亮的那一刻。

   交互对齐产品 SettingsPanel 的词表逻辑：批量粘贴（空格 / 逗号 / 顿号 / 分号分隔）、
   Set 去重、单词 ≤20 字、总数 ≤200。
   注：**换行不算分隔符**——输入框是单行 `<input>`，浏览器按规范会剥掉 value 里的 \n，
   多行粘贴会被并成一个词（产品同样如此，其正则里的 \n 是死代码）。
   ================================================================== */
const DICT_MAX = 200;
const DICT_WORD_MAX = 20;

/**
 * 规范化词表：去空白、去重、单词截断、总数上限（与产品主进程 saveSearchDict 同口径）。
 *
 * 用 for 循环而非 forEach：forEach 里的 `return` 只跳过当前项、**不中断遍历**，
 * 那样 200 上限会完全失效（灌 250 个仍是 250 个）。
 */
function normalizeDict(words) {
  const seen = new Set();
  const out = [];
  const list = words || [];
  for (let i = 0; i < list.length; i++) {
    const t = String(list[i] == null ? '' : list[i]).trim().slice(0, DICT_WORD_MAX);
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= DICT_MAX) break;
  }
  return out;
}

function dictHtml() {
  const dict = S.searchDict || [];
  const ro = S.readonly;
  const full = dict.length >= DICT_MAX;

  const tags = dict.length
    ? '<div class="dict-tags big">' + dict.map((w, i) =>
        '<span class="dict-tag">' + esc(w) +
        (ro ? '' : '<b data-dict-del="' + i + '" title="移除">' + ico('x', 9) + '</b>') +
        '</span>').join('') + '</div>'
    : '<div class="empty sm"><div class="ic">' + ico('type', 22) + '</div>还没有词条<br>把专有名词加进来，搜索时它会被当作一个整词</div>';

  return '<div class="page">' +
    // 面包屑（微软设置式）：词表是系统设置的子页，顶部可一键返回父页
    '<div class="crumb">' +
      '<button class="crumb-link" data-goto="settings">' + ico('settings', 12) + ' 系统设置</button>' +
      '<span class="crumb-sep">' + ico('chevron-right', 12) + '</span>' +
      '<span class="crumb-cur">搜索词表</span>' +
    '</div>' +
    '<div class="panel-head ph-row">' +
      '<div><h2>' + ico('type', 15) + ' 搜索词表</h2>' +
        '<div class="desc">共 ' + dict.length + ' / ' + DICT_MAX + ' 个词条 · 仅保存在本地数据目录</div></div>' +
      '<button class="btn" data-goto="search">' + ico('search', 12) + ' 去搜索</button>' +
    '</div>' +

    '<div class="callout" style="margin-bottom:16px"><span class="i">' + ico('info', 14) + '</span>' +
      '<span>把分词器不认识的专有名词加进来，搜索时会作为<b>整词</b>优先匹配：命中它的条目排得更前，' +
      '并在结果里整词高亮。<b>不影响能不能搜到</b>——中文两字词即使不加也能召回，' +
      '词表解决的是「排序靠后」与「高亮被切碎」。</span></div>' +

    '<div class="sec-card"><div class="sc-h">' + ico('plus', 13) + ' 添加词条</div>' +
    '<div class="frow">' +
      '<div class="inrow">' +
        '<input id="dictInput" placeholder="可一次粘贴多个，用空格或逗号分隔"' + (ro || full ? ' disabled' : '') + '>' +
        '<button class="btn" id="btnDictAdd" disabled>' + ico('plus', 12) + ' 添加</button>' +
      '</div>' +
      '<div class="hint">' + (full
        ? '已达上限 ' + DICT_MAX + ' 个词条，请先移除一些再添加'
        : '单个词最长 ' + DICT_WORD_MAX + ' 字；重复与空白会自动去掉') + '</div>' +
    '</div>' +
    '</div>' +

    '<div class="sec-card"><div class="sc-h">' + ico('list', 13) + ' 现有词条' +
      '<span class="sc-n">' + dict.length + '</span></div>' + tags + '</div>' +

    // 独立页签才放得下的内容：告诉用户什么词值得加，避免这里变成垃圾场
    '<div class="sec-card"><div class="sc-h">' + ico('info', 13) + ' 什么词值得加</div>' +
    '<div class="dict-guide">' +
      '<div class="dg-col">' +
        '<div class="dg-h yes">' + ico('check', 12) + ' 值得加</div>' +
        '<ul>' +
          '<li><b>三字以上的专有名词</b>：产品代号、机构名、术语（如「励销可诺」「布尔什维克」）——分词器会把它们切成单字</li>' +
          '<li><b>新造词与行业黑话</b>：词典还没收录的词（如「词元」）</li>' +
          '<li><b>缩写与代号</b>：项目代号、内部编号、人名简称</li>' +
        '</ul>' +
      '</div>' +
      '<div class="dg-col">' +
        '<div class="dg-h no">' + ico('x', 12) + ' 不必加</div>' +
        '<ul>' +
          '<li><b>常见两字词</b>：日程、会议、笔记——分词器本来就认得</li>' +
          '<li><b>单字</b>：没有区分度，只会把无关条目顶上来</li>' +
          '<li><b>整句话</b>：搜索时你输入的是查询，词表里的长句几乎不会与之匹配</li>' +
        '</ul>' +
      '</div>' +
    '</div>' +
    '</div>' +
  '</div>';
}

/* ==================================================================
   联网能力管理（独立页签）

   与词表同款组织：管理动作（增删改 / 启停 / 设当前 / 测试）集中在此，
   系统设置里只留状态摘要与「去管理」入口。
   ================================================================== */
const WEB_PROVIDERS = [
  ['tavily', 'Tavily Search', '一次调用同时返回结果与正文'],
  ['brave', 'Brave Search', '独立索引，需配合正文抓取'],
  ['searxng', 'SearXNG', '自建实例，查询不经商业第三方']
];

function webHtml() {
  const items = (S.web && S.web.items) || [];
  const ro = S.readonly;
  const list = items.length
    ? '<div class="web-list">' + items.map(w =>
        '<div class="web-item' + (w.id === S.web.currentId ? ' cur' : '') + '">' +
          '<span class="wi-p">' + ico('globe', 12) + ' ' + esc(w.provider) +
            (w.id === S.web.currentId ? '<span class="badge">当前</span>' : '') +
            (w.enabled ? '' : '<span class="tag-off">已停用</span>') + '</span>' +
          '<span class="wi-k mono">' + esc(w.endpoint || '默认端点') + ' · ' + maskKey(w.key) + '</span>' +
          '<span class="wi-a">' +
            // 启停开关：静态可见，不依赖悬停
            '<button class="iconbtn" data-web-toggle="' + w.id + '" title="' + (w.enabled ? '停用' : '启用') + '"' + (ro ? ' disabled' : '') + '>' +
              ico(w.enabled ? 'power' : 'power', 12) + '</button>' +
            (w.id === S.web.currentId ? '' : '<button class="iconbtn" data-web-use="' + w.id + '" title="设为当前"' + (ro ? ' disabled' : '') + '>' + ico('check', 12) + '</button>') +
            '<button class="iconbtn" data-web-edit="' + w.id + '" title="编辑"' + (ro ? ' disabled' : '') + '>' + ico('pencil', 12) + '</button>' +
            '<button class="iconbtn del" data-web-del="' + w.id + '" title="删除"' + (ro ? ' disabled' : '') + '>' + ico('trash', 12) + '</button>' +
          '</span>' +
        '</div>').join('') + '</div>'
    : '<div class="empty sm"><div class="ic">' + ico('globe', 22) + '</div>还没有联网能力<br>添加一个搜索服务商后，AI 才能联网检索公开信息</div>';

  return '<div class="page">' +
    // 面包屑（微软设置式）：联网能力是系统设置的子页
    '<div class="crumb">' +
      '<button class="crumb-link" data-goto="settings">' + ico('settings', 12) + ' 系统设置</button>' +
      '<span class="crumb-sep">' + ico('chevron-right', 12) + '</span>' +
      '<span class="crumb-cur">联网能力</span>' +
    '</div>' +
    '<div class="panel-head ph-row">' +
      '<div><h2>' + ico('globe', 15) + ' 联网能力</h2>' +
        '<div class="desc">共 ' + items.length + ' 个 · 当前：' +
          (items.find(w => w.id === S.web.currentId) ? esc(items.find(w => w.id === S.web.currentId).provider) : '未指定') +
        '</div></div>' +
      '<span><button class="btn primary" id="btnAddWeb"' + (ro ? ' disabled' : '') + '>' + ico('plus', 13) + ' 添加联网能力</button> ' +
      '<button class="btn" id="btnTestWeb"' + (items.length ? '' : ' disabled') + '>' + ico('power', 12) + ' 测试连接</button></span>' +
    '</div>' +

    '<div class="callout" style="margin-bottom:16px"><span class="i">' + ico('globe', 14) + '</span>' +
      '<span>添加一个搜索服务商后，AI 才能联网检索公开信息（新闻、资料等）。未添加时联网工具不存在，AI 无从调用。联网时，仅搜索关键词与要抓取的网址会发送给该服务商。</span></div>' +

    '<div class="sec-card"><div class="sc-h">' + ico('list', 13) + ' 已添加的能力' +
      '<span class="sc-n">' + items.length + '</span></div>' + list + '</div>' +
  '</div>';
}

/* ==================================================================
   模型管理（ModelsPanel.tsx + ModelFormModal.tsx）
   FR-29 接口协议必填 / FR-30 vision / FR-49 测试连接
   ================================================================== */
function modelsHtml() {
  const rows = S.models.length
    ? '<table class="mtable"><thead><tr>' +
        '<th style="width:34px">#</th><th style="width:24%">名称</th><th>接口地址</th>' +
        '<th style="width:13%">API Key</th><th style="width:88px">协议</th><th style="width:150px;text-align:right">操作</th>' +
      '</tr></thead><tbody>' +
      S.models.map((m, i) =>
        '<tr>' +
          '<td class="mono dim">' + (i + 1) + '</td>' +
          '<td><div class="nm">' + esc(m.name) + (m.id === S.currentModelId ? '<span class="badge">当前</span>' : '') + '</div>' +
            '<div class="mono" style="margin-top:2px">' + esc(m.model) +
            (m.vision ? '<span class="tag-vision" title="多模态（视觉）模型">' + ico('image', 9) + ' 视觉</span>' : '') + '</div></td>' +
          '<td class="mono">' + esc(m.url) + '</td>' +
          '<td class="mono">' + maskKey(m.key) + '</td>' +
          '<td><span class="tag-proto">' + esc(m.protocol === 'responses' ? 'responses' : 'chat') + '</span></td>' +
          '<td><div class="acts">' +
            (m.id === S.currentModelId ? '' : '<button class="iconbtn" data-use="' + m.id + '" title="设为当前">' + ico('check', 12) + '</button>') +
            '<button class="iconbtn" data-test-model="' + m.id + '" title="测试连接">' + ico('power', 12) + '</button>' +
            '<button class="iconbtn" data-edit="' + m.id + '" title="编辑">' + ico('pencil', 12) + '</button>' +
            '<button class="iconbtn del" data-del="' + m.id + '" title="删除">' + ico('trash', 12) + '</button>' +
          '</div></td>' +
        '</tr>').join('') + '</tbody></table>'
    : '<div class="empty"><div class="ic">' + ico('puzzle', 26) + '</div>还没有模型</div>';

  return '<div class="page wide">' +
    '<div class="panel-head ph-row">' +
      '<div><h2>' + ico('puzzle', 15) + ' 模型管理</h2>' +
        '<div class="desc">共 ' + S.models.length + ' 个 · 点击行末图标测试、编辑或删除</div></div>' +
      '<button class="btn primary" id="btnAddModel">' + ico('plus', 13) + ' 添加模型</button>' +
    '</div>' +
    '<div class="callout" style="margin-bottom:16px"><span class="i">' + ico('info', 14) + '</span>' +
      '<span>程序不内置 AI，也不提供 AI 服务；您需要自行到 AI 平台申请 AI 接口使用密钥进行配置。</span></div>' +
    rows +
  '</div>';
}

/* ==================================================================
   系统设置（SettingsPanel.tsx）
   存储目录 / 默认模型 / 请求超时(FR-50) / 联网能力(FR-63a) / 搜索词表入口
   （词表管理已独立成 'dict' 页签，此处只留跳转）
   ================================================================== */
function settingsHtml() {
  const p = S.profile;
  const webItems = (S.web && S.web.items) || [];

  const dict = (S.searchDict || []);
  return '<div class="page">' +
    '<div class="panel-head"><h2>' + ico('settings', 15) + ' 系统设置</h2><div class="desc">全部保存在本地</div></div>' +
    // 单说明框 + 三条编号列表（对齐产品 settings.privacy.1/2/3 与 callout-list-block）
    '<div class="callout callout-list-block"><span class="i">' + ico('lock', 14) + '</span>' +
      '<ol>' +
        '<li>安装后即可使用，没有远程服务器，无需注册账号或登录。</li>' +
        '<li>本程序所有数据全部保存在本地，不会提供任何远程服务也不会分析本地数据。</li>' +
        '<li>如需备份，请自行使用网盘或 NAS 工具同步存储目录下的数据。</li>' +
      '</ol>' +
    '</div>' +

    /* 分段卡片（微软设置式）：每段一块，分界明确；子页用面包屑返回本页 */
    '<div class="sec-card"><div class="sc-h">' + ico('hard-drive', 13) + ' 存储</div>' +
    '<div class="frow" style="margin-bottom:0"><label>文件保存目录</label>' +
      '<div class="inrow"><input id="setDataDir" value="' + esc(p.dataDir) + '" placeholder="未设置" readonly>' +
      '<button class="btn" id="btnPickDir">浏览…</button></div>' +
      '<div class="hint">聊天内容与笔记数据均保存在此目录；改换目录只是切换到新目录的数据，原目录数据保留。</div></div>' +
    '</div>' +

    // 默认模型 + 超时同属「模型调用」，合为一张卡（不再切成两张）
    '<div class="sec-card"><div class="sc-h">' + ico('puzzle', 13) + ' 模型调用' +
      // 上下文入口：在设置里就能跳去模型管理（与词表子页入口同思路）
      '<span class="sc-goto" data-goto="models">去管理模型' + ico('chevron-right', 12) + '</span></div>' +
    '<div class="frow"><label>对话默认模型</label><select id="setDefaultModel">' +
      (S.models.length
        ? '<option value="">（未指定）</option>' + S.models.map(m => '<option value="' + m.id + '"' + (m.id === p.defaultModelId ? ' selected' : '') + '>' + esc(m.name) + '</option>').join('')
        : '<option value="">（还没有模型）</option>') +
    '</select></div>' +
    '<div class="frow" style="margin-bottom:0"><label>请求超时（秒）</label>' +
      '<input id="setLlmTimeout" type="number" min="5" max="300" value="' + esc(String(p.llmTimeout || 60)) + '">' +
      '<div class="hint">等待模型响应的时间上限。</div></div>' +
    '</div>' +

    '<div class="sec-card"><div class="sc-h">' + ico('globe', 13) + ' 联网能力' +
      '<span class="sc-goto" data-goto="web">去管理联网能力' + ico('chevron-right', 12) + '</span></div>' +
    // 当前能力用下拉选择（与「对话默认模型」同款交互）；增删改启停在子页
    '<div class="frow"><label>当前联网能力</label><select id="setCurrentWeb">' +
      (webItems.length
        ? '<option value="">（未指定）</option>' + webItems.map(w =>
            '<option value="' + w.id + '"' + (w.id === S.web.currentId ? ' selected' : '') + '>' +
            esc(w.provider) + (w.enabled ? '' : '（已停用）') + '</option>').join('')
        : '<option value="">（还没有联网能力）</option>') +
    '</select>' +
    '<div class="hint">AI 联网检索时使用的搜索服务商；添加、启停与删除请去「管理联网能力」。</div></div>' +
    '<div class="frow chk"><label class="chk-l"><input type="checkbox" id="setConfirmWeb"' + (S.web.confirmBeforeWeb ? ' checked' : '') + '><span>每次联网前询问我</span></label></div>' +
    '<div class="frow" style="margin-bottom:0"><label>工具轮次上限</label>' +
      '<input id="setMaxRounds" type="number" min="1" max="6" step="1" value="' + esc(String(S.web.maxRounds || 3)) + '">' +
      '<div class="hint">一次对话里 AI 最多调用几轮工具（1–6），越大越灵活也越费额度</div></div>' +
    '</div>' +

    // 搜索词表已独立成页签，此处是它在父页的规整入口（微软设置式的子页行）
    '<div class="sec-card"><div class="sc-h">' + ico('type', 13) + ' 搜索词表</div>' +
    '<div class="dict-link" data-goto="dict">' + ico('type', 14) +
      '<span class="dl-b"><span class="dl-t">专有名词 / 新词</span>' +
      '<span class="dl-d">' + (dict.length ? '已添加 ' + dict.length + ' 个词条' : '还没有词条') + ' · 点击进入管理</span></span>' +
      '<span class="dl-go">' + ico('chevron-right', 14) + '</span>' +
    '</div>' +
    '</div>' +

    '<div style="margin-top:18px"><button class="btn primary" id="btnSaveSettings">' + ico('save', 12) + ' 保存设置</button></div>' +
  '</div>';
}

/* ==================================================================
   个人信息（PersonalPanel.tsx）
   昵称 / 头像（含裁剪 FR-41）/ 界面语言（FR-42 四语，不提供繁中）
   ================================================================== */
function personalHtml() {
  const p = S.profile;
  const langOpts = LANGS.map(l =>
    '<option value="' + l[0] + '"' + (p.lang === l[0] ? ' selected' : '') + '>' + esc(l[1]) + '</option>').join('');
  return '<div class="page">' +
    '<div class="panel-head"><h2>' + ico('user', 15) + ' 个人信息</h2><div class="desc">仅保存在本地，不涉及账号体系</div></div>' +
    '<div class="frow"><label>昵称</label><input id="pfName" value="' + esc(p.name) + '" placeholder="未设置"></div>' +
    '<div class="fsec">头像</div>' +
    '<div class="avatar-edit">' +
      // 点击大头像即选图；相机角标提示可点击（对齐产品 PersonalPanel）
      '<div class="avatar-big" id="avatarPrev" title="选择图片…" style="' + (p.avatar ? 'background-image:url(' + p.avatar + ')' : '') + '">' +
        (p.avatar ? '' : esc((p.name || 'U').charAt(0).toUpperCase())) +
        '<span class="cam">' + ico('camera', 13) + '</span>' +
      '</div>' +
      '<div class="avatar-side">' +
        '<div class="avatar-btns">' +
          '<button class="btn sm" id="btnPickAvatar">选择图片…</button>' +
          (p.avatar ? '<button class="btn sm danger" id="btnClearAvatar" title="清除">' + ico('trash', 12) + ' 清除</button>' : '') +
        '</div>' +
        '<div class="hint">仅存本机，不上传。</div>' +
      '</div>' +
    '</div>' +
    '<input type="file" id="avatarInput" accept="image/*" hidden>' +
    '<div class="fsec">界面语言</div>' +
    '<div class="frow"><select id="pfLang">' + langOpts + '</select></div>' +
    '<div style="margin-top:18px"><button class="btn primary" id="btnSavePersonal">' + ico('save', 12) + ' 保存</button></div>' +
  '</div>';
}

/* ==================================================================
   偏好设置（PrefsPanel.tsx）
   FR-43 预设 / FR-44 自定义主题 / FR-45 八项 Seed
   FR-46 已部分废止：不含「导出主题 css」与「恢复默认」按钮
   ================================================================== */
/** #rrggbb / rgb(...) / 空 → 可填入 color input 的 hex */
function toHex(v) {
  const s = String(v || '').trim();
  const m = /^#?([0-9a-f]{6})$/i.exec(s);
  if (m) return '#' + m[1].toLowerCase();
  const rgb = s.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (rgb) {
    const h = n => (+n).toString(16).padStart(2, '0');
    return '#' + h(rgb[1]) + h(rgb[2]) + h(rgb[3]);
  }
  return '#000000';
}

function prefsHtml() {
  const p = S.profile;
  const seeds = activeSeeds();
  const custom = isCustomTheme();
  const cards = THEMES.map(t =>
    '<div class="theme-card' + (p.theme === t.id ? ' sel' : '') + '" data-theme-pick="' + t.id + '" title="' + esc(t.name) + '">' +
      '<div class="sw">' + t.swatch.map(c => '<i style="background:' + c + '"></i>').join('') + '</div>' +
      '<div class="nm">' + esc(t.name) + '</div>' +
    '</div>').join('');
  const customCards = (p.customThemes || []).map(t => {
    const m = deriveMap(Object.assign(presetSeeds('dark'), t.seeds || {}));
    return '<div class="theme-card' + (p.theme === t.id ? ' sel' : '') + '" data-theme-pick="' + t.id + '" title="' + esc(t.name) + '">' +
      '<div class="sw"><i style="background:' + m['--bg'] + '"></i><i style="background:' + m['--bg-elev-2'] + '"></i><i style="background:' + m['--accent'] + '"></i></div>' +
      '<div class="nm">' + esc(t.name) +
        (p.theme === t.id ? '<span class="rm" data-theme-del="' + t.id + '" title="删除此主题">' + ico('x', 10) + '</span>' : '') +
      '</div>' +
    '</div>';
  }).join('');
  return '<div class="page">' +
    '<div class="panel-head"><h2>' + ico('palette', 15) + ' 偏好设置</h2><div class="desc">当前主题：' + esc(activeName()) + '</div></div>' +
    '<div class="fsec">主题</div>' +
    '<div class="themes">' + cards + customCards +
      '<div class="theme-card add" data-theme-new="1" title="新建自定义主题">' +
        '<div class="sw plus">＋</div><div class="nm">自定义</div>' +
      '</div>' +
    '</div>' +
    '<div class="fsec">核心颜色' + (custom ? '' : '（需先选中自定义主题）') + '</div>' +
    '<div class="color-rows' + (custom ? '' : ' locked') + '">' +
      SEED_PICKER_FIELDS.map(f =>
        '<div class="color-row"><label>' + esc(f[1]) + '</label>' +
        '<input type="color" data-seed="' + f[0] + '"' + (custom ? '' : ' disabled') + ' value="' + esc(toHex(seeds[f[0]])) + '"></div>').join('') +
    '</div>' +
    '<div class="frow" style="margin-top:6px"><div class="hint">自定义主题从当前主题复制一份；改背景时记得同步前景色以保证对比度。' +
      '回到深色直接点选「深色」预设卡即可（FR-46：不再单独提供导出与恢复默认按钮）。</div></div>' +
  '</div>';
}

/* ==================================================================
   关于（AboutPanel.tsx）
   ================================================================== */
function aboutHtml() {
  const ua = navigator.userAgent;
  const plat = /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '未知';
  const m = curModel();
  const STACK = ['Electron', 'SolidJS', 'SQLite (node:sqlite)', 'SQLite FTS5', 'electron-log', 'electron-builder'];
  return '<div class="page">' +
    '<div class="panel-head"><h2>' + ico('info', 15) + ' 关于</h2></div>' +
    '<div class="about">' +
      '<div class="about-logo">K</div>' +
      '<h2>Knote</h2>' +
      '<div class="ver">v' + esc(APP_VERSION) + '</div>' +
      '<div class="stack">' + STACK.map(s => '<span>' + esc(s) + '</span>').join('') + '</div>' +
      '<p>一个基于 AI 的 PC 桌面日程管理器。本项目将 AI 作为交互核心，通过自然语言对话完成日程、记事、随笔等管理工作，同时保留完整的图形界面手动操作通道。</p>' +
      '<div class="fsec">本机信息</div>' +
      '<div class="kv"><span class="k">平台</span><span class="v">' + esc(plat) + '</span></div>' +
      '<div class="kv"><span class="k">存储目录</span><span class="v">' + esc(S.profile.dataDir || '未设置') + '</span></div>' +
      '<div class="kv"><span class="k">本地条目</span><span class="v">日程 ' + S.schedule.length + ' · 记事 ' + S.notes.length + ' · 随笔 ' + S.essays.length + ' · 回收站 ' + S.trash.length + '</span></div>' +
      '<div class="kv"><span class="k">当前模型</span><span class="v">' + esc(m ? (m.name + ' / ' + m.model) : '未配置') + '</span></div>' +
    '</div>' +
  '</div>';
}
