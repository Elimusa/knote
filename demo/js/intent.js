/* ==================================================================
   意图层（原型替身）

   **与产品的差异（务必知晓）**：
   产品的意图理解由真实大模型完成（function calling 输出结构化动作），
   本地正则降级引擎已被明确移除（见需求文档 §4.4 变更说明）。
   原型无网络、无 Key，无法调用模型，故此处保留本地解析作为**替身**，
   目的只是驱动界面交互形状：流式正文、act 行、页签指令、拒绝路径。

   替身刻意保留了产品的两条硬约束：
    - 未配置模型 → 如实报错，绝不假装听懂（ER-05 / MODEL_NOT_CONFIGURED）
    - 解锁与回收站操作 → 拒绝执行，指路界面（FR-60f / FR-62j）
   ================================================================== */
const DAY_RE = /(大后天|后天|明天|今天|周一|周二|周三|周四|周五|周六|周日|周天|\d{1,2}月\d{1,2}[日号])/;
const CN_NUM = {'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10,'十一':11,'十二':12};

function parseTime(text) {
  const half = /点\s*半/.test(text);
  const m = text.match(/(\d{1,2})\s*[:：]\s*(\d{2})/) || text.match(/(\d{1,2})\s*点/) || text.match(/([一二两三四五六七八九十]{1,3})\s*点/);
  let h = null, mi = 0;
  if (m) {
    h = /^[一二两三四五六七八九十]+$/.test(m[1]) ? CN_NUM[m[1]] : parseInt(m[1], 10);
    const colon = text.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
    const cnMin = text.match(/点\s*(\d{1,2})\s*分/);
    if (colon) mi = parseInt(colon[2], 10);
    else if (cnMin) mi = parseInt(cnMin[1], 10);
    else if (half) mi = 30;
  }
  if (h == null) return null;
  const period = text.match(/(凌晨|早上|上午|中午|下午|傍晚|晚上)/);
  if (period) {
    const p = period[1];
    if ((p === '下午' || p === '傍晚' || p === '晚上') && h < 12) h += 12;
    if (p === '中午' && h < 11) h += 1;
  }
  if (h > 23) h -= 12;
  return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
}

/** 中文相对日 → ISO 日期（原型替身：产品由模型解析） */
function dayToIso(word) {
  if (!word) return todayIso();
  const rel = { '今天': 0, '明天': 1, '后天': 2, '大后天': 3 };
  if (rel[word] != null) return isoDayOffset(rel[word]);
  const wd = { '周一': 1, '周二': 2, '周三': 3, '周四': 4, '周五': 5, '周六': 6, '周日': 0, '周天': 0 };
  if (wd[word] != null) {
    const d = new Date();
    const cur = d.getDay();
    let delta = (wd[word] - cur + 7) % 7;
    if (delta === 0) delta = 7; // 「周日」等指向下一个，不是今天
    return isoDayOffset(delta);
  }
  const md = word.match(/(\d{1,2})月(\d{1,2})[日号]/);
  if (md) {
    const d = new Date();
    let mo = +md[1] - 1, day = +md[2];
    const guess = new Date(d.getFullYear(), mo, day);
    if (guess < new Date(d.getFullYear(), d.getMonth(), d.getDate())) guess.setFullYear(d.getFullYear() + 1);
    return isoDay(guess);
  }
  return todayIso();
}

function stripMeta(text) {
  return text
    .replace(/(\d{1,2})\s*[:：]\s*(\d{2})/g, ' ').replace(/(\d{1,2})\s*点\s*(半|(\d{1,2})?\s*分?)?/g, ' ')
    .replace(/[一二两三四五六七八九十]{1,3}\s*点\s*(半|\d{1,2}\s*分?)?/g, ' ')
    .replace(/(大后天|后天|明天|今天|昨晚|早上|凌晨|上午|中午|下午|傍晚|晚上)/g, ' ')
    .replace(/(周[一二三四五六日天]|\d{1,2}月\d{1,2}[日号])/g, ' ')
    .replace(/(帮我|给我|请|麻烦|提醒我|记一下|记下|记录一下|新建|创建|添加|加一个|加条|写一段|写一篇|写个)/g, ' ')
    .replace(/[\s，,。！!？?、]+/g, ' ')
    .trim();
}

/**
 * 意图解析。返回：
 *  { text, acts: [html...], open: {kind, ...} | null, reasoning: string|null, web: object|null }
 * acts 为已渲染的 act 行 HTML（走产品的 string 兼容形态，见 render.js demoAct）
 */
function interpret(text) {
  const t = String(text || '').trim();

  // 未配置模型：如实报错，不执行任何操作（ER-05）
  if (!curModel()) {
    return {
      text: '我还没法工作：尚未配置模型。\n\n请到 头像菜单 → 模型管理 添加一个模型并设为当前，之后我就能理解你的话了。\n\n这期间你仍然可以在右侧页签里手动增删改查与检索——本地操作不经网络。',
      acts: [demoAct('err', 'MODEL_NOT_CONFIGURED', '未配置模型', 'circle-x')],
      open: { kind: 'models' },
      reasoning: null,
      web: null,
      status: 'misconfigured'
    };
  }
  return route(t);
}

function route(t) {
  const R = (text, acts, open, extra) => Object.assign({ text: text, acts: acts || [], open: open || null, reasoning: null, web: null }, extra || {});

  /* ---- 解锁：拒绝执行（FR-60f）---- */
  if (/(解锁|解开锁|取消锁定)/.test(t)) {
    return R(
      '解锁这件事我不能替你做。\n\n锁定是用来防误操作的，如果我能随手解开，它就失去意义了。请在右侧列表里点那条内容上的 🔒 图标，确认后即可解锁。',
      [demoAct('warn', '拒绝执行', '解锁需在界面上确认（FR-60f）', 'triangle-alert')],
      null
    );
  }

  /* ---- 回收站操作：拒绝执行（FR-62j）---- */
  if (/(回收站|恢复刚|还原|清空回收)/.test(t) && /(恢复|还原|清空|看看|打开)/.test(t)) {
    return R(
      '回收站的操作需要你自己来。\n\n恢复与彻底删除都是不可逆判断，我不代为决定。请点 头像菜单 → 回收站（或首页的功能入口），在那里逐条恢复或清空。',
      [demoAct('warn', '拒绝执行', '回收站需用户自行操作（FR-62j）', 'triangle-alert')],
      { kind: 'trash' }
    );
  }

  /* ---- 加锁（FR-60）---- */
  if (/(锁上|锁定|加锁)/.test(t)) {
    const target = stripMeta(t).replace(/(锁上|锁定|加锁)/g, '').trim();
    const hit = findItem(target);
    if (!hit) return R('没找到跟「' + (target || '…') + '」匹配的条目，能说得再具体些吗？', [demoAct('warn', '未匹配到条目', null, 'triangle-alert')], null);
    if (hit.item.locked) return R('「' + hit.item.title + '」已经是锁定状态了，不用重复操作。', [demoAct('info', '已锁定', typeName(hit.type) + ' · ' + hit.item.title, 'info')], null);
    if (S.readonly) return R('当前是只读模式（数据格式比软件更新），不能改动任何内容。', [demoAct('err', 'STORE_READONLY', '只读模式下拒绝写入', 'circle-x')], null);
    setLock(hit.type, hit.item.id, true);
    return R('锁好了：' + typeName(hit.type) + '「' + hit.item.title + '」。锁定后它不能再被编辑或删除，要改的话先在界面上解锁。',
      [demoAct('ok', '已锁定', typeName(hit.type) + ' · ' + hit.item.title, 'lock')],
      { kind: hit.type });
  }

  /* ---- 联网搜索（FR-63）---- */
  const webQuery = t.match(/(?:联网|上网|网上)(?:搜索|搜一下|查一下|搜|查)\s*[：:]?\s*(.*)$/);
  if (webQuery && webQuery[1].trim()) {
    const q = webQuery[1].trim().replace(/[的了吗呢？?。]/g, '');
    const cur = (S.web.items || []).find(w => w.id === S.web.currentId);
    if (!cur || !cur.enabled) {
      return R(
        '我现在还不能联网检索：尚未添加并启用联网能力。\n\n请到 头像菜单 → 系统设置 → 联网能力 添加一个服务商（Tavily / Brave / 自建 SearXNG）并启用。程序不内置任何 Key。',
        [demoAct('warn', 'WEB_NOT_CONFIGURED', '未添加联网能力', 'triangle-alert')],
        { kind: 'settings' }
      );
    }
    const web = fakeWebResult(q, cur.provider);
    return R(
      web.digest + '\n\n已把 ' + web.sources.length + ' 条来源整理到右侧的联网结果页签，角标 [n] 可点开对应原文核对。需要的话可以「存为记事」或「存为随笔」。',
      [demoAct('ok', '联网检索完成', cur.provider + ' · ' + web.sources.length + ' 条来源', 'globe')],
      { kind: 'webresult', query: q, web: web }
    );
  }

  /* ---- 本地搜索 ---- */
  const sm = t.match(/(?:搜索|搜一下|查一下|找找|查找|检索)\s*[：:]?\s*(.*)$/);
  if (sm && sm[1].trim()) {
    const q = sm[1].trim().replace(/[的了吗呢？?。]/g, '');
    const hits = searchHits(q);
    return R('检索「' + q + '」，命中 ' + hits.length + ' 条，已在右侧打开。点任意一条可以看到它的详情。',
      [demoAct('info', '全文检索', '关键词 ' + q + ' · ' + hits.length + ' 条命中', 'search')],
      { kind: 'search', query: q });
  }

  /* ---- 删除：按 id 精确删除 = 移入回收站（FR-20 / FR-62）---- */
  if (/(删掉|删除|移除)/.test(t)) {
    const target = stripMeta(t).replace(/(删掉|删除|移除)/g, '').trim();
    const cands = findItems(target);
    if (!cands.length) {
      return R('没找到跟「' + (target || '…') + '」匹配的条目。\n\n我不会凭标题猜测就删除——说得更具体些，或先在搜索页签里找到它。',
        [demoAct('warn', '未匹配到条目', '拒绝猜测式删除（FR-20）', 'triangle-alert')], null);
    }
    if (cands.length > 1) {
      return R('「' + target + '」匹配到 ' + cands.length + ' 条，我不确定你指哪一条：\n\n' +
          cands.slice(0, 5).map((c, i) => (i + 1) + '. ' + typeName(c.type) + '「' + c.item.title + '」').join('\n') +
          '\n\n请说清是哪一条，或直接在右侧列表里删。',
        [demoAct('warn', '候选不唯一', cands.length + ' 条匹配，请用户选择', 'triangle-alert')],
        { kind: cands[0].type });
    }
    const hit = cands[0];
    if (hit.item.locked) {
      return R('「' + hit.item.title + '」已锁定，我不能删。\n\n锁定就是为了防误删；确实要删的话，先在界面上点 🔒 解锁。',
        [demoAct('err', 'ITEM_LOCKED', typeName(hit.type) + ' · ' + hit.item.title, 'lock')],
        { kind: hit.type });
    }
    if (S.readonly) {
      return R('当前是只读模式（数据格式比软件更新），不能删除任何内容。',
        [demoAct('err', 'STORE_READONLY', '只读模式下拒绝写入', 'circle-x')], null);
    }
    moveToTrash(hit.type, hit.item.id);
    return R('已把' + typeName(hit.type) + '「' + hit.item.title + '」移入回收站。\n\n删除不是立即消失——你可以在回收站里恢复它。',
      [demoAct('ok', '移入回收站', typeName(hit.type) + ' · ' + hit.item.title, 'trash')],
      { kind: hit.type });
  }

  /* ---- 查看 ---- */
  if (/(看看|查看|列出|显示|有什么)/.test(t)) {
    if (/(日程|安排|计划|会议)/.test(t)) {
      const od = overdueCount();
      return R('已打开日程，共 ' + S.schedule.length + ' 条' + (od ? '，其中 ' + od + ' 条已过期未完成' : '') + '。',
        [demoAct('info', '打开日程', S.schedule.length + ' 条' + (od ? ' · ' + od + ' 条过期' : ''), 'calendar')],
        { kind: 'schedule' });
    }
    if (/(记事|笔记)/.test(t)) {
      return R('已打开记事，共 ' + S.notes.length + ' 条。', [demoAct('info', '打开记事', S.notes.length + ' 条', 'notebook-pen')], { kind: 'notes' });
    }
    if (/(随笔|文章)/.test(t)) {
      return R('已打开随笔，共 ' + S.essays.length + ' 篇。', [demoAct('info', '打开随笔', S.essays.length + ' 篇', 'pen-line')], { kind: 'essays' });
    }
    if (/(回收站)/.test(t)) {
      return R('回收站里有 ' + S.trash.length + ' 条。恢复与彻底删除都需要你自己操作。',
        [demoAct('info', '打开回收站', S.trash.length + ' 条', 'trash')], { kind: 'trash' });
    }
  }

  /* ---- 新建日程 ---- */
  const tm = parseTime(t);
  const dm = t.match(DAY_RE);
  if (tm && (/(提醒|日程|安排|开会|会议|约|见|碰)/.test(t) || dm)) {
    if (S.readonly) return R('当前是只读模式，不能新建内容。', [demoAct('err', 'STORE_READONLY', '只读模式下拒绝写入', 'circle-x')], null);
    const word = dm ? dm[1] : '今天';
    const day = dayToIso(word);
    const title = stripMeta(t).replace(/(提醒我|提醒|安排|日程)/g, '').trim() || '待办事项';
    const id = newId();
    S.schedule.push({ id: id, day: day, time: tm, title: title, detail: '', done: false, locked: false });
    return R('好的，已加到日程：' + relDay(day, todayIso(), curLocale()) + ' ' + tm + '「' + title + '」。\n\n点它可以查看详情，或直接在列表里编辑。',
      [demoAct('ok', '新建日程', relDay(day, todayIso(), curLocale()) + ' ' + tm + ' · ' + title, 'calendar')],
      { kind: 'schedule' });
  }

  /* ---- 新建记事 ---- */
  if (/(记一下|记下|记录|笔记|备忘)/.test(t)) {
    if (S.readonly) return R('当前是只读模式，不能新建内容。', [demoAct('err', 'STORE_READONLY', '只读模式下拒绝写入', 'circle-x')], null);
    const content = stripMeta(t).replace(/(记一下|记下|记录一下|记录|笔记|备忘)/g, '').trim() || t;
    const title = content.slice(0, 14);
    const id = newId();
    S.notes.unshift({ id: id, title: title, content: content, updated: Date.now(), locked: false });
    return R('记下了：「' + title + '」，已放进记事。右侧可以直接打开编辑。',
      [demoAct('ok', '新建记事', title, 'notebook-pen')],
      { kind: 'noteedit', itemId: id });
  }

  /* ---- 新建随笔 ---- */
  if (/(写一段|写一篇|写个|随笔|感想|想法)/.test(t)) {
    if (S.readonly) return R('当前是只读模式，不能新建内容。', [demoAct('err', 'STORE_READONLY', '只读模式下拒绝写入', 'circle-x')], null);
    const topic = stripMeta(t).replace(/(写一段|写一篇|写个|随笔|感想|想法|关于)/g, '').trim() || '随想';
    const body = '「' + topic + '」这件事值得写下来。\n\n起初只是一些零散的念头，梳理之后发现核心其实只有一个：把重复的操作交给工具，把判断留给自己。好的工具应该退到背后，让人专注在内容本身，而不是花在摆弄界面上。\n\n以上是草稿，想调整语气或补充内容，直接跟我说。';
    const id = newId();
    S.essays.unshift({ id: id, title: topic, body: body, updated: Date.now(), locked: false });
    return R('写好了《' + topic + '》，已在右侧打开编辑器，你可以接着改。',
      [demoAct('ok', '新建随笔', topic, 'pen-line')],
      { kind: 'essayedit', itemId: id });
  }

  /* ---- 纯对话：不动数据（FR-21 之外的兜底之一）---- */
  if (/^(你好|您好|hi|hello|在吗|谢谢|帮我起草|帮我想)/i.test(t)) {
    return R('你好。日程、记事、随笔和检索都可以交给我，直接说需求就行。\n\n比如「明天下午3点跟老王开会」「记一下今天读完了第三章」「搜索 Tauri」。',
      [], null);
  }

  /* ---- 未识别：不执行任何操作，请求换个说法 ---- */
  return R('我没太理解你的意思，所以没有动任何数据。\n\n可以换个说法，或说得更具体些，例如：\n· 明天下午3点跟老王开会\n· 记一下今天读完了第三章\n· 锁上关于春的踏青这篇随笔\n· 搜索 Tauri',
    [demoAct('warn', '未识别意图', '未执行任何操作', 'triangle-alert')], null);
}

/**
 * 找出所有候选（FR-20：多条候选时必须让用户选，不得猜）。
 * 与旧版 findItem 的关键区别：返回**全部**匹配而非第一个命中。
 */
function findItems(target) {
  if (!target) return [];
  const words = target.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out = [];
  ['schedule', 'notes', 'essays'].forEach(type => {
    collection(type).forEach(it => {
      const hay = (it.title + ' ' + (it.content || it.body || it.detail || '') + ' ' + (it.day || '') + ' ' + (it.time || '')).toLowerCase();
      if (words.some(w => hay.includes(w))) out.push({ type: type, item: it });
    });
  });
  return out;
}

/** 单条命中（兼容旧调用）：多条时返回 null，强制走澄清路径 */
function findItem(target) {
  const c = findItems(target);
  return c.length === 1 ? c[0] : null;
}

/**
 * 联网结果替身（FR-63）。
 * 原型不真实联网：构造结构与产品 WebResult 一致的结果，
 * 以便点验结果页签的整理稿 / 角标 / 来源列表 / 存为记事随笔 等交互。
 */
function fakeWebResult(q, provider) {
  const at = Date.now();
  const sites = [
    { site: 'example.com', title: q + ' 的现状与趋势分析' },
    { site: 'news.example.org', title: '关于「' + q + '」的几点观察' },
    { site: 'blog.example.net', title: q + '：从入门到实践' }
  ];
  const sources = sites.map((s, i) => ({
    title: s.title,
    url: 'https://' + s.site + '/article/' + (i + 1),
    site: s.site,
    date: isoDayOffset(-i),
    snippet: '这是第 ' + (i + 1) + ' 条来源的摘要片段，说明与「' + q + '」相关的核心事实与数据。',
    content: '这是第 ' + (i + 1) + ' 条来源的正文片段（原型未真实抓取网页）。\n\n产品中此处由 fetch_url 抓取原文并抽取正文，' +
      '受 SSRF 边界保护（协议白名单 / 私网段拦截 / 2MB 上限 / 15s 超时 / 重定向逐跳校验）。'
  }));
  return {
    query: q,
    provider: provider,
    at: at,
    digest: '关于「' + q + '」，综合 ' + sources.length + ' 条来源可以这样概括：\n\n' +
      '一是整体方向明确，各方对趋势的判断基本一致 [1]；二是落地细节仍有分歧，尤其在成本与节奏上 [2]；' +
      '三是已有可参考的实践案例，但适用条件需要具体评估 [3]。\n\n' +
      '（原型未真实联网，以上为结构示意；角标可点开对应来源核对。）',
    sources: sources
  };
}
