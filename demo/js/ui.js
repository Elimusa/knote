/* ==================================================================
   交互层：发送与流式 / 页签 / 对话管理 / 抽屉 / 弹窗 / 各面板事件 / 初始化

   与产品的对应关系：
    - sendMessage + streamTick   ← chat.ts 的流式（chat:chunk / reasoning / act / done）
    - 页签与脏标记确认           ← TabBar.tsx + store.ts closeTab
    - 历史对话改名/删除/锁定     ← ChatTop.tsx
    - 各 data-* 委托             ← 对应 panel / drawer 的 onClick
   ================================================================== */

const input = $('#chatInput'), sendBtn = $('#sendBtn');
function syncSend() {
  // 流式期间按钮变「停止」（与产品同位置切换，不并排）
  if (stream.active) {
    sendBtn.disabled = false;
    sendBtn.innerHTML = ico('square', 11) + ' 停止';
    sendBtn.title = '停止生成';
    sendBtn.classList.add('stop');
    return;
  }
  sendBtn.classList.remove('stop');
  sendBtn.innerHTML = '发送';
  sendBtn.title = '';
  // 锁定/离线时禁发（对齐产品 Composer：placeholder 与禁用态随状态切换）
  const conv = curConv();
  if (conv && conv.locked) {
    sendBtn.disabled = true;
    input.placeholder = '对话已锁定，无法发送';
    return;
  }
  if (S.chatStatus !== 'online') {
    sendBtn.disabled = true;
    input.placeholder = 'AI 不可用，无法发送';
    return;
  }
  input.placeholder = '说些什么…';
  sendBtn.disabled = !input.value.trim() && !pendingFiles.length;
}
input.addEventListener('input', syncSend);
input.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onSendClick(); }
});
sendBtn.addEventListener('click', onSendClick);

function onSendClick() {
  if (stream.active) stopStream();
  else sendMessage();
}

/* ---------- 附件（文件 / 图片） ---------- */
$('#btnFile').addEventListener('click', () => $('#fileInput').click());
$('#btnImage').addEventListener('click', () => $('#imageInput').click());
$('#fileInput').addEventListener('change', e => addFiles(e.target.files, false));
$('#imageInput').addEventListener('change', e => addFiles(e.target.files, true));

function fmtSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}
function addFiles(list, isImage) {
  Array.from(list).forEach(f => {
    const item = { name: f.name, size: f.size, kind: isImage || /^image\//.test(f.type) ? 'image' : 'file' };
    if (item.kind === 'image' && f.size < 3 * 1024 * 1024) {
      const r = new FileReader();
      r.onload = () => { item.dataUrl = r.result; renderChips(); };
      r.readAsDataURL(f);
    }
    pendingFiles.push(item);
  });
  $('#fileInput').value = ''; $('#imageInput').value = '';
  renderChips(); syncSend();
}
function renderChips() {
  $('#fileChips').innerHTML = pendingFiles.map((f, i) =>
    '<span class="ci-file">' +
      (f.dataUrl ? '<img src="' + f.dataUrl + '" alt="">' : (f.kind === 'image' ? '🖼' : '📎')) +
      '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(f.name) + '</span>' +
      '<span class="sz">' + fmtSize(f.size) + '</span>' +
      '<span class="rm" data-rm="' + i + '" title="移除">×</span>' +
    '</span>'
  ).join('');
}
$('#fileChips').addEventListener('click', e => {
  const rm = e.target.closest('[data-rm]');
  if (!rm) return;
  pendingFiles.splice(+rm.dataset.rm, 1);
  renderChips(); syncSend();
});

/* ==================================================================
   发送与流式（模拟产品的 chunk / reasoning / act / done 事件序列）
   ================================================================== */
function nextMsgId(conv) {
  return conv.messages.reduce((mx, m) => Math.max(mx, m.id || 0), 0) + 1;
}

function sendMessage(preset) {
  if (stream.active) return;
  const conv0 = curConv();
  if (conv0 && conv0.locked) { toast('对话已锁定', true); return; } // chat.lockedToast 语义：锁定不可发送
  if (S.chatStatus !== 'online') { toast('AI 不可用', true); return; }
  const text = (preset != null ? preset : input.value).trim();
  const atts = pendingFiles;
  if (!text && !atts.length) return;

  // 联网前询问（W05b，对齐产品 onChatWebConfirm）：勾选后 AI 要联网就先弹确认，
  // 不允许则本次回复不联网（替身实现：产品由主进程挂起等待，原型在此前置拦截）
  const r0 = interpret(text || '我发送了 ' + atts.length + ' 个附件');
  if (S.web.confirmBeforeWeb && r0.web && r0.web.sources && r0.web.sources.length) {
    const targets = r0.web.sources.map(s => '· ' + s.url).join('\n');
    if (!confirm('允许本次联网？\n\nAI 请求联网访问以下内容：\n\n' + targets +
        '\n\n你的日程、记事、随笔与对话不会自动发送；只有上面列出的关键词/网址会发给搜索服务商。\n\n（允许 / 不允许）')) {
      r0.web = null;
      if (r0.open && r0.open.kind === 'webresult') r0.open = null;
      toast('已取消联网：本次回复不检索');
    }
  }
  const r = r0;

  const conv = curConv();
  conv.messages.push({
    id: nextMsgId(conv), role: 'user',
    text: text || (atts.length ? '（附件 ' + atts.length + ' 个）' : ''),
    ts: Date.now(), act: null, reasoning: null,
    atts: atts.length ? clone(atts) : null, web: null
  });
  conv.updatedAt = Date.now();
  if (!conv.titleCustom && convTitle(conv) !== conv.title) conv.title = convTitle(conv);
  pendingFiles = [];
  if (preset == null) input.value = '';
  renderChips(); syncSend(); renderMessages(); save();

  // 意图里若带状态变化（未配置模型）立即反映到横幅
  if (r.status) { S.chatStatus = r.status; renderBanners(); }
  else if (S.chatStatus !== 'online' && curModel()) { S.chatStatus = 'online'; renderBanners(); }

  // 建一条空的 AI 消息，随后流式填充
  const aiId = nextMsgId(conv);
  conv.messages.push({ id: aiId, role: 'ai', text: '', ts: Date.now(), act: null, reasoning: null, atts: null, web: r.web || null });

  stream.active = true;
  stream.convId = conv.id;
  stream.msgId = aiId;
  stream.text = '';
  stream.reasoning = '';
  stream.acts = [];
  stream.reasoningOpen = false;
  syncSend();

  // 思考流（推理模型才有）：正文之前先流一段
  const hasReasoning = !!(r.acts && r.acts.length);
  const reasoningText = hasReasoning
    ? '用户想要的是「' + (text || '（附件）').slice(0, 20) + '」。\n先确认目标对象与类型，再决定用哪个工具；有多条候选时不能猜，得让用户选。'
    : '';
  let ri = 0;
  const reasonStep = () => {
    if (!stream.active) return;
    if (ri < reasoningText.length) {
      stream.reasoning = reasoningText.slice(0, ri + 3);
      ri += 3;
      renderMessages();
      stream.timer = setTimeout(reasonStep, 18);
    } else {
      stream.timer = setTimeout(bodyStep, 120);
    }
  };

  // 正文流式 + act 逐条出现（产品的 chat:act 是在等待期间就推的）
  const full = r.text || '';
  let bi = 0;
  let actIdx = 0;
  const bodyStep = () => {
    if (!stream.active) return;
    // 正文打到一半时把 act 行推出来（模拟多轮工具调用的实时反馈）
    if (actIdx < (r.acts || []).length && bi > full.length * 0.35) {
      stream.acts.push(r.acts[actIdx++]);
    }
    if (bi < full.length) {
      stream.text = full.slice(0, bi + 2);
      bi += 2;
      renderMessages();
      stream.timer = setTimeout(bodyStep, 16);
      return;
    }
    // 收尾：剩余 act 补齐 → 落库 → done
    while (actIdx < (r.acts || []).length) stream.acts.push(r.acts[actIdx++]);
    finishStream(r);
  };

  stream.timer = setTimeout(hasReasoning ? reasonStep : bodyStep, 260);
}

/** 流式结束：把累积结果落库，打开页签，重绘 */
function finishStream(r) {
  clearTimeout(stream.timer);
  const conv = S.conversations.find(c => c.id === stream.convId);
  const m = conv && conv.messages.find(x => x.id === stream.msgId);
  if (m) {
    m.text = stream.text;
    m.reasoning = stream.reasoning || null;
    m.act = actsBlock(stream.acts);
    m.web = r.web || null;
    m.ts = Date.now();
  }
  stream.active = false;
  stream.timer = null;
  conv.updatedAt = Date.now();
  save();
  renderMessages();
  renderTabs();
  renderPanel();
  renderTrashBadge();
  syncSend();
  // 打开页签（chat:done 携带 open）
  if (r.open) applyOpen(r.open);
}

/** 按意图返回的 open 指令打开页签 */
function applyOpen(o) {
  if (!o || !o.kind) return;
  const spec = { kind: o.kind };
  if (o.query != null) spec.query = o.query;
  if (o.itemId != null) spec.itemId = o.itemId;
  const id = openTab(spec);
  // 联网结果页签的数据挂在该条消息上；此处把结果存到页签，供 webResultHtml 读取
  if (o.kind === 'webresult' && o.web) {
    const tab = S.tabs.find(t => t.id === id);
    if (tab) { tab.web = o.web; tab.msgId = stream.msgId; }
  }
  save();
  renderTabs();
  renderPanel();
}

/* ==================================================================
   页签交互（FR-16 / FR-17）
   ================================================================== */
$('#tabs').addEventListener('click', e => {
  const x = e.target.closest('[data-close-tab]');
  if (x) {
    e.stopPropagation();
    const id = +x.dataset.closeTab;
    const tab = S.tabs.find(t => t.id === id);
    // FR-17：有未保存改动时二次确认（文案对齐产品 editor.discard.*）
    if (tab && tab.dirty && !confirm('放弃未保存的修改？\n\n关闭后当前内容将丢失。\n\n（放弃 / 取消）')) return;
    closeTab(id);
    save(); renderTabs(); renderPanel();
    return;
  }
  const tab = e.target.closest('[data-tab]');
  if (tab) {
    switchTab(+tab.dataset.tab);
  }
});

/** 切换页签；离开脏页签前二次确认（FR-17） */
function switchTab(id) {
  const cur = activeTab();
  if (cur && cur.dirty && cur.id !== id) {
    if (!confirm('放弃未保存的修改？\n\n关闭后当前内容将丢失。\n\n（放弃 / 取消）')) return;
    cur.dirty = false;
  }
  S.activeTabId = id;
  save(); renderTabs(); renderPanel();
}

/* ==================================================================
   新对话 / 历史对话（含改名、删除、锁定）
   ================================================================== */
$('#btnNewChat').addEventListener('click', () => {
  newConversation();
  save(); renderMessages(); renderHistory(); closePops();
  input.focus();
  toast('已开始新对话');
});
$('#btnHistory').addEventListener('click', e => {
  e.stopPropagation();
  const open = $('#popHistory').classList.contains('open');
  closePops(); renderHistory();
  if (!open) $('#popHistory').classList.add('open');
});
$('#popHistory').addEventListener('click', e => {
  // 锁定（FR-60b：仅防删）
  const lock = e.target.closest('[data-conv-lock]');
  if (lock) {
    e.stopPropagation();
    if (lock.disabled) return;
    const id = +lock.dataset.convLock;
    const c = S.conversations.find(x => x.id === id);
    if (!c) return;
    if (c.locked) {
      if (!unlockWithConfirm('conversations', id, convTitle(c))) return;
    } else {
      setLock('conversations', id, true); // 加锁直接执行（对齐产品 ChatTop.lockConv）
    }
    save(); renderHistory(); renderMessages(); syncSend();
    return;
  }
  // 改名（FR-11a：改名后置 titleCustom，不再被自动命名覆盖；产品走必填表单）
  const rn = e.target.closest('[data-conv-rename]');
  if (rn) {
    e.stopPropagation();
    if (rn.disabled) return;
    const id = +rn.dataset.convRename;
    const c = S.conversations.find(x => x.id === id);
    if (!c) return;
    if (c.locked) { toast('对话已锁定', true); return; }
    renameConvId = id;
    $('#crName').value = convTitle(c);
    openM('#mConvRename');
    setTimeout(() => { const i = $('#crName'); i.focus(); i.select(); }, 0);
    return;
  }
  // 删除（FR-11b / FR-62：移入回收站，可恢复；已锁定的不显示此入口）
  const del = e.target.closest('[data-conv-del]');
  if (del) {
    e.stopPropagation();
    if (del.disabled) return;
    const id = +del.dataset.convDel;
    const c = S.conversations.find(x => x.id === id);
    if (!c) return;
    if (c.locked) { toast('该对话已锁定，解锁后才能删除', true); return; }
    // 对话是「过程」，日程/记事/随笔是「结果」：删过程不动结果，确认文案逐字对齐产品 chat.deleteMsg
    if (!confirm('确定删除「' + convTitle(c) + '」吗？\n\n将把该对话及其 ' + convMsgCount(c) +
        ' 条消息移入回收站，之后可在回收站恢复。\n对话中创建的日程、记事、随笔会保留，不受影响。')) return;
    S.trash.unshift({ id: id, kind: 'conversations', deletedAt: Date.now(), payload: clone(c) });
    S.conversations = S.conversations.filter(x => x.id !== id);
    if (S.currentConvId === id) {
      S.currentConvId = S.conversations.length ? S.conversations[0].id : null;
      if (!S.conversations.length) newConversation();
    }
    save(); renderMessages(); renderHistory(); renderTrashBadge(); closePops(); syncSend();
    toast('已删除对话 · 可在回收站恢复');
    return;
  }
  // 点击切换对话
  const h = e.target.closest('[data-conv]');
  if (h) {
    S.currentConvId = +h.dataset.conv;
    save(); renderMessages(); renderHistory(); closePops();
  }
});

/* 改名表单确认：必填；空或同名不落库不提示（对齐产品 ChatTop 改名弹窗） */
let renameConvId = null;
$('#btnConvRenameOk').addEventListener('click', () => {
  const c = S.conversations.find(x => x.id === renameConvId);
  renameConvId = null;
  closeAllM();
  if (!c) return;
  const v = ($('#crName').value || '').trim().slice(0, 40);
  if (!v || v === convTitle(c)) return;
  c.title = v;
  c.titleCustom = true;
  save(); renderHistory(); renderTabs();
  toast('已重命名');
});

/* ==================================================================
   头像菜单：所有配置项都以页签打开（含回收站，FR-24）
   ================================================================== */
function closePops() { $$('.pop').forEach(p => p.classList.remove('open')); }
$('#avatar').addEventListener('click', e => {
  e.stopPropagation();
  const open = $('#popAvatar').classList.contains('open');
  closePops();
  if (!open) { renderTrashBadge(); $('#popAvatar').classList.add('open'); }
});
document.addEventListener('click', closePops);
$$('.pop').forEach(p => p.addEventListener('click', e => e.stopPropagation()));

$('#popAvatar').addEventListener('click', e => {
  const it = e.target.closest('[data-act]');
  if (!it) return;
  closePops();
  openTab({ kind: it.dataset.act });
  save(); renderTabs(); renderPanel();
});

/* 输入区第三行的模型下拉 */
$('#ciModel').addEventListener('change', () => {
  const v = +$('#ciModel').value;
  if (!v) return;
  S.currentModelId = v;
  S.profile.defaultModelId = v;
  save(); renderModelSelect();
  toast('已切换为 ' + curModel().name);
});

/* ==================================================================
   遮罩 / 抽屉 / 弹窗的通用开关
   ================================================================== */
function openM(sel) { $(sel).classList.add('open'); }
function closeAllM() { $$('.mask').forEach(m => m.classList.remove('open')); }
$$('[data-close]').forEach(el => el.addEventListener('click', closeAllM));
$$('.mask').forEach(m => m.addEventListener('click', e => {
  // DirGate 不可关闭（对齐产品 DirGate：Esc/遮罩不关）
  if (e.target === m && m.id !== 'dirGate') closeAllM();
}));

/* 抽屉关闭（点 × / 取消 / 遮罩） */
document.addEventListener('click', e => {
  const cl = e.target.closest('[data-close-drawer]');
  if (cl) {
    const id = cl.dataset.closeDrawer;
    if (id === 'mSchDrawer' && schDrawerDirty() && !confirm('放弃未保存的修改？\n\n关闭后当前内容将丢失。\n\n（放弃 / 取消）')) return;
    if (id === 'mSchDrawer') drawerSchId = null;
    if (id === 'mSchView') detailSchId = null;
    closeDrawer(id);
    return;
  }
});
$$('.drawer-mask').forEach(m => m.addEventListener('click', e => {
  // 只认点在遮罩本身；点在面板内不关闭（与产品同口径）
  if (e.target !== m) return;
  if (m.id === 'mSchDrawer' && schDrawerDirty() && !confirm('放弃未保存的修改？\n\n关闭后当前内容将丢失。\n\n（放弃 / 取消）')) return;
  if (m.id === 'mSchDrawer') drawerSchId = null;
  if (m.id === 'mSchView') detailSchId = null;
  closeDrawer(m.id);
}));

/* 设置页数值即时夹取（对齐产品：llmTimeout onChange 夹 5–300、maxRounds onBlur 夹 1–6） */
document.addEventListener('change', e => {
  if (e.target.id === 'setLlmTimeout') {
    const n = parseInt(e.target.value, 10);
    e.target.value = String(isFinite(n) ? Math.min(300, Math.max(5, Math.round(n))) : 60);
  }
});
document.addEventListener('blur', e => {
  if (e.target.id === 'setMaxRounds') {
    const cur = S.web.maxRounds || 3;
    const n = parseInt(e.target.value, 10);
    e.target.value = String(isFinite(n) ? Math.min(6, Math.max(1, Math.round(n))) : cur);
  }
}, true);

/* 搜索命中卡键盘可达（role=button：Enter / 空格打开，对齐产品 SearchPanel） */
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const hit = e.target.closest && e.target.closest('.hit[data-hit-open]');
  if (!hit) return;
  e.preventDefault();
  hit.click();
});

/* 全局快捷键：Escape 关闭最上层；Ctrl+S 保存编辑器 */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if ($('#mSchDrawer').classList.contains('present') || $('#mSchView').classList.contains('present')) {
      closeBothDrawers();
      return;
    }
    if ($('#dirGate').classList.contains('open')) return; // 目录门不可 Esc 关
    closePops();
    closeAllM();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    // 日程抽屉打开时 Ctrl+S 保存抽屉（对齐产品 ScheduleDrawer 的快捷键）
    if ($('#mSchDrawer').classList.contains('present')) {
      const btn = $('#btnSaveSch');
      if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
      return;
    }
    const btn = $('#btnEdSave');
    if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
  }
});

/* ==================================================================
   模型表单（FR-29 协议 / FR-30 vision / FR-49 测试连接）
   ================================================================== */
let editModelId = null;
function openModelForm(id) {
  editModelId = id || null;
  const m = id ? S.models.find(x => x.id === id) : null;
  $('#mfTitle').textContent = m ? '编辑模型' : '添加模型';
  $('#mfName').value = m ? m.name : '';
  $('#mfKey').value = m ? m.key : '';
  $('#mfKey').placeholder = m ? '留空表示不改动已有 Key' : 'sk-…';
  $('#mfUrl').value = m ? m.url : '';
  $('#mfModel').value = m ? m.model : '';
  $('#mfProtocol').value = m ? (m.protocol || 'chat') : 'chat';
  $('#mfVision').checked = m ? !!m.vision : false;
  openM('#mModelForm');
  $('#mfName').focus();
}

$('#btnTestModel').addEventListener('click', () => {
  const url = $('#mfUrl').value.trim(), model = $('#mfModel').value.trim();
  const key = $('#mfKey').value.trim();
  if (!url || !model || (!key && !editModelId)) { toast('先填齐接口地址、模型 ID 与 Key', true); return; }
  const btn = $('#btnTestModel');
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = ico('loader-circle', 12) + ' 测试中…';
  // FR-49：发一条极短非流式请求，成功返回耗时（原型不真实发请求，模拟耗时与结果）
  setTimeout(() => {
    btn.disabled = false;
    btn.innerHTML = old;
    const ms = 200 + Math.floor(Math.random() * 500);
    toast('连接正常 · ' + ms + ' ms · ' + model);
  }, 700);
});

$('#btnSaveModel').addEventListener('click', () => {
  const name = $('#mfName').value.trim(), url = $('#mfUrl').value.trim();
  const key = $('#mfKey').value.trim(), model = $('#mfModel').value.trim();
  const protocol = $('#mfProtocol').value === 'responses' ? 'responses' : 'chat';
  const vision = $('#mfVision').checked;
  if (!name || !url || !model) { toast('请填齐带 * 的字段', true); return; }
  if (editModelId) {
    const m = S.models.find(x => x.id === editModelId);
    // key 留空表示不改动（掩码约定）
    Object.assign(m, { name, url, model, protocol, vision });
    if (key) m.key = key;
  } else {
    if (!key) { toast('请填 API Key', true); return; }
    const id = newId();
    S.models.push({ id, name, url, key, model, protocol, vision });
    if (!S.currentModelId) { S.currentModelId = id; S.profile.defaultModelId = id; }
  }
  // 配置了模型 → 从 misconfigured 恢复
  if (S.chatStatus === 'misconfigured' && S.models.length) S.chatStatus = 'online';
  save(); closeAllM(); renderPanel(); renderModelSelect(); renderBanners();
  toast(editModelId ? '已保存' : '已添加');
});

/* ==================================================================
   联网能力表单（FR-63a）
   ================================================================== */
let editWebId = null;
function openWebForm(id) {
  editWebId = id || null;
  const w = id ? (S.web.items || []).find(x => x.id === id) : null;
  $('#wfTitle').textContent = w ? '编辑联网能力' : '添加联网能力';
  $('#wfProvider').value = w ? w.provider : 'tavily';
  $('#wfKey').value = w ? w.key : '';
  $('#wfEndpoint').value = w ? (w.endpoint || '') : '';
  $('#wfEnabled').checked = w ? !!w.enabled : true;
  openM('#mWebForm');
}
$('#btnSaveWeb').addEventListener('click', () => {
  const provider = $('#wfProvider').value;
  const key = $('#wfKey').value.trim();
  const endpoint = $('#wfEndpoint').value.trim();
  const enabled = $('#wfEnabled').checked;
  if (provider !== 'searxng' && !key && !editWebId) { toast('该服务商需要 API Key', true); return; }
  if (!S.web.items) S.web.items = [];
  if (editWebId) {
    const w = S.web.items.find(x => x.id === editWebId);
    Object.assign(w, { provider, endpoint, enabled });
    if (key) w.key = key;
  } else {
    const id = newId();
    S.web.items.push({ id, provider, key, endpoint, enabled });
    if (!S.web.currentId) S.web.currentId = id;
  }
  save(); closeAllM(); renderPanel();
  toast(editWebId ? '已保存' : '已添加联网能力');
});

/* ==================================================================
   头像裁剪（FR-41）：拖动平移 + 滚轮/滑杆缩放，导出 256×256 PNG
   ================================================================== */
const crop = { img: null, x: 0, y: 0, scale: 1, dragging: false, sx: 0, sy: 0 };

function openCropper(dataUrl) {
  const img = new Image();
  img.onload = () => {
    crop.img = img;
    crop.scale = 256 / Math.min(img.width, img.height);
    crop.x = 0; crop.y = 0;
    $('#cropZoom').value = String(1);
    openM('#mAvatarCrop');
    drawCrop();
  };
  img.src = dataUrl;
}

function drawCrop() {
  const cv = $('#cropCanvas');
  if (!cv || !crop.img) return;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = 'var(--bg-elev-2)';
  ctx.fillRect(0, 0, 256, 256);
  const s = crop.scale * (parseFloat($('#cropZoom').value) || 1);
  const w = crop.img.width * s, h = crop.img.height * s;
  ctx.drawImage(crop.img, (256 - w) / 2 + crop.x, (256 - h) / 2 + crop.y, w, h);
}

(function bindCropper() {
  const cv = $('#cropCanvas');
  if (!cv) return;
  cv.addEventListener('pointerdown', e => {
    crop.dragging = true; crop.sx = e.clientX - crop.x; crop.sy = e.clientY - crop.y;
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', e => {
    if (!crop.dragging) return;
    crop.x = e.clientX - crop.sx; crop.y = e.clientY - crop.sy;
    drawCrop();
  });
  cv.addEventListener('pointerup', () => { crop.dragging = false; });
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    const z = $('#cropZoom');
    const next = Math.min(4, Math.max(1, (parseFloat(z.value) || 1) + (e.deltaY < 0 ? 0.08 : -0.08)));
    z.value = String(next);
    drawCrop();
  }, { passive: false });
  $('#cropZoom').addEventListener('input', drawCrop);
  $('#btnCropReset').addEventListener('click', () => {
    crop.x = 0; crop.y = 0; $('#cropZoom').value = '1'; drawCrop();
  });
  $('#btnCropSave').addEventListener('click', () => {
    if (!crop.img) return;
    S.profile.avatar = $('#cropCanvas').toDataURL('image/png');
    save(); closeAllM(); renderTop(); renderPanel();
    toast('头像已更新');
  });
})();

/* ==================================================================
   页签内容内的事件（委托到内容容器）
   ================================================================== */
$('#tabContent').addEventListener('click', e => {
  const T = e.target;

  /* ---- 首页：月历导航 / 选日 / 功能入口 / 概览 / 示例指令 / 最近对话 ---- */
  const calNav = T.closest('[data-cal-nav]');
  if (calNav) {
    homeViewMonth = new Date(homeViewMonth.getFullYear(), homeViewMonth.getMonth() + (+calNav.dataset.calNav), 1);
    renderPanel(); return;
  }
  if (T.closest('[data-cal-today]')) {
    homeViewMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    homeSelDay = todayIso();
    renderPanel(); return;
  }
  const calDay = T.closest('[data-cal-day]');
  if (calDay) {
    homeSelDay = calDay.dataset.calDay;
    if (calDay.dataset.calInmonth === '0') {
      const d = parseIsoDay(homeSelDay);
      if (d) homeViewMonth = new Date(d.getFullYear(), d.getMonth(), 1);
    }
    renderPanel(); return;
  }
  const goto = T.closest('[data-goto]');
  if (goto) { openTab({ kind: goto.dataset.goto }); save(); renderTabs(); renderPanel(); return; }
  const cmd = T.closest('[data-cmd]');
  if (cmd) { input.value = cmd.dataset.cmd; syncSend(); sendMessage(); return; }
  const openConv = T.closest('[data-open-conv]');
  if (openConv) {
    S.currentConvId = +openConv.dataset.openConv;
    save(); renderMessages(); renderPanel(); return;
  }

  /* ---- 视图切换（FR-33：列表 / 卡片） ---- */
  const vt = T.closest('[data-view]');
  if (vt) {
    const [kind, mode] = vt.dataset.view.split(':');
    S.views[kind] = mode;
    save(); renderPanel(); return;
  }

  /* ---- 新建（FR-37：三类对象的「增」入口） ---- */
  const nw = T.closest('[data-new]');
  if (nw) {
    const kind = nw.dataset.new;
    if (S.readonly) { toast('当前是只读模式，不能新建', true); return; }
    if (kind === 'schedule') { openSchDrawer(null); return; }
    if (kind === 'notes') { openTab({ kind: 'noteedit', itemId: null, title: '新建记事' }); save(); renderTabs(); renderPanel(); return; }
    if (kind === 'essays') { openTab({ kind: 'essayedit', itemId: null, title: '新建随笔' }); save(); renderTabs(); renderPanel(); return; }
  }

  /* ---- 日程行操作 ---- */
  const schView = T.closest('[data-sch-view]');
  if (schView) { openSchDetail(+schView.dataset.schView); return; }
  const schDone = T.closest('[data-sch-done]');
  if (schDone && !schDone.disabled) {
    const s = S.schedule.find(x => x.id === +schDone.dataset.schDone);
    if (s && s.locked) { toast('ITEM_LOCKED：已锁定，不能切换完成态', true); return; }
    toggleDone(+schDone.dataset.schDone);
    save(); renderData(); return;
  }
  const schLock = T.closest('[data-sch-lock]');
  if (schLock && !schLock.disabled) { handleLock('schedule', +schLock.dataset.schLock); return; }
  const schEdit = T.closest('[data-sch-edit]');
  if (schEdit && !schEdit.disabled) { openSchDrawer(+schEdit.dataset.schEdit); return; }
  const schDel = T.closest('[data-sch-del]');
  if (schDel && !schDel.disabled) { handleDelete('schedule', +schDel.dataset.schDel); return; }

  /* ---- 记事 / 随笔：查看、编辑、锁定、删除 ---- */
  const openRead = T.closest('[data-open-read]');
  if (openRead) {
    const [kind, id] = openRead.dataset.openRead.split(':');
    openTab({ kind: kind, itemId: +id });
    save(); renderTabs(); renderPanel(); return;
  }
  const openEdit = T.closest('[data-open-edit]');
  if (openEdit && !openEdit.disabled) {
    const [kind, id] = openEdit.dataset.openEdit.split(':');
    openTab({ kind: kind, itemId: +id });
    save(); renderTabs(); renderPanel(); return;
  }
  const objLock = T.closest('[data-obj-lock]');
  if (objLock && !objLock.disabled) {
    const [kind, id] = objLock.dataset.objLock.split(':');
    handleLock(kind, +id); return;
  }
  const objDel = T.closest('[data-obj-del]');
  if (objDel && !objDel.disabled) {
    const [kind, id] = objDel.dataset.objDel.split(':');
    handleDelete(kind, +id); return;
  }

  /* ---- 编辑器：保存 / 切栏 / 陈旧处理 ---- */
  if (T.closest('#btnEdSave')) { saveEditor(); return; }
  if (T.closest('[data-ed-pane]')) {
    const sp = $('.editor-split');
    if (sp) sp.classList.toggle('pane-prev');
    return;
  }
  if (T.closest('[data-ed-reload]')) {
    const tab = activeTab(); if (tab) tab.stale = false;
    renderPanel(); toast('已重新载入'); return;
  }
  if (T.closest('[data-ed-ignore]')) {
    // 覆盖保存：保留当前输入，仅定点移除横幅（不整页重绘，避免丢失输入焦点）
    const tab = activeTab(); if (tab) tab.stale = false;
    const bar = $('#edStaleBar'); if (bar) bar.remove();
    return;
  }

  /* ---- 回收站（FR-62） ---- */
  const trRestore = T.closest('[data-trash-restore]');
  if (trRestore && !trRestore.disabled) {
    const [kind, id] = trRestore.dataset.trashRestore.split(':');
    const entry = S.trash.find(x => x.kind === kind && x.id === +id);
    const t = entry && entry.payload ? (entry.payload.title || convTitle(entry.payload)) : '';
    if (restoreFromTrash(kind, +id)) {
      save(); renderData();
      if (kind === 'conversations') { renderMessages(); renderHistory(); renderTabs(); syncSend(); }
      toast('已恢复「' + t + '」');
    }
    return;
  }
  const trPurge = T.closest('[data-trash-purge]');
  if (trPurge && !trPurge.disabled) {
    const [kind, id] = trPurge.dataset.trashPurge.split(':');
    const entry = S.trash.find(x => x.kind === kind && x.id === +id);
    const t = entry && entry.payload ? (entry.payload.title || convTitle(entry.payload)) : '';
    // 危险动作：二次确认（彻底删除不可撤销）
    if (!confirm('彻底删除「' + t + '」？\n\n此操作不可恢复。')) return;
    if (purgeFromTrash(kind, +id)) { save(); renderData(); toast('已彻底删除'); }
    return;
  }
  if (T.closest('[data-trash-clear]')) {
    const n = S.trash.length;
    if (!n) return;
    if (!confirm('彻底删除回收站里的全部 ' + n + ' 条？\n\n此操作不可恢复。')) return;
    const removed = clearTrash();
    save(); renderData(); toast('已清空回收站（' + removed + ' 条）');
    return;
  }

  /* ---- 搜索：执行 / 分页 / 命中打开 ---- */
  if (T.closest('#btnSearch')) { runSearch(); return; }
  const pg = T.closest('[data-page]');
  if (pg && !pg.disabled) {
    searchState.page = Math.max(0, searchState.page + (+pg.dataset.page));
    renderPanel(); return;
  }
  const hitOpen = T.closest('[data-hit-open]');
  if (hitOpen) {
    const [kind, id] = hitOpen.dataset.hitOpen.split(':');
    // 日程没有内容页签，走详情抽屉；记事/随笔走阅读页签
    if (kind === 'schedule') { openSchDetail(+id); return; }
    openTab({ kind: kind === 'notes' ? 'noteread' : 'essayread', itemId: +id });
    save(); renderTabs(); renderPanel(); return;
  }

  /* ---- 联网结果页签（FR-63） ---- */
  const wrToggle = T.closest('[data-wr-toggle]');
  if (wrToggle) {
    const b = document.querySelector('[data-wr-body="' + wrToggle.dataset.wrToggle + '"]');
    if (!b) return;
    const show = b.style.display === 'none';
    b.style.display = show ? 'block' : 'none';
    const lab = wrToggle.querySelector('.wr-tl');
    if (lab) lab.textContent = show ? '收起摘录' : '展开摘录';
    return;
  }
  const wrOpen = T.closest('[data-wr-open]');
  if (wrOpen) {
    const tab = activeTab();
    const s = tab && tab.web && tab.web.sources[+wrOpen.dataset.wrOpen];
    // 产品走主进程 SSRF 校验后 shell.openExternal；原型仅提示
    toast('将在系统浏览器打开：' + (s ? s.url : ''), false);
    return;
  }
  const wrJump = T.closest('[data-wr-jump]');
  if (wrJump) {
    const b = document.querySelector('[data-wr-body="' + (+wrJump.dataset.wrJump - 1) + '"]');
    if (b) { b.style.display = 'block'; b.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    return;
  }
  const wrSave = T.closest('[data-wr-save]');
  if (wrSave) {
    const tab = activeTab();
    if (!tab || !tab.web) return;
    if (S.readonly) { toast('当前是只读模式，不能新建', true); return; }
    const kind = wrSave.dataset.wrSave;
    const w = tab.web;
    // 对齐产品：仅预填草稿开编辑页签，用户点保存才落库（不直接写库）
    const title = '搜索：' + w.query;
    const body = w.digest + '\n\n## 来源\n\n' +
      w.sources.map((s, i) => (i + 1) + '. [' + s.title + '](' + s.url + ') — ' + s.site + (s.date ? ' · ' + s.date : '')).join('\n');
    openTab({ kind: kind === 'notes' ? 'noteedit' : 'essayedit', draft: { title, body } });
    save(); renderTabs(); renderPanel();
    return;
  }

  /* ---- 模型管理 ---- */
  if (T.closest('#btnAddModel')) { openModelForm(null); return; }
  const testM = T.closest('[data-test-model]');
  if (testM) {
    const id = +testM.dataset.testModel;
    const m = S.models.find(x => x.id === id);
    testM.disabled = true;
    const old = testM.innerHTML;
    testM.innerHTML = ico('loader-circle', 12);
    setTimeout(() => {
      testM.disabled = false; testM.innerHTML = old;
      toast('连接成功 · ' + (200 + Math.floor(Math.random() * 500)) + 'ms');
    }, 700);
    return;
  }
  const use = T.closest('[data-use]');
  if (use) {
    S.currentModelId = +use.dataset.use;
    S.profile.defaultModelId = S.currentModelId;
    if (S.chatStatus === 'misconfigured') S.chatStatus = 'online';
    save(); renderPanel(); renderModelSelect(); renderBanners();
    toast('已设为当前模型');
    return;
  }
  const edit = T.closest('[data-edit]');
  if (edit) { openModelForm(+edit.dataset.edit); return; }
  const del = T.closest('[data-del]');
  if (del) {
    const id = +del.dataset.del;
    const m = S.models.find(x => x.id === id);
    if (!confirm('删除「' + (m ? m.name : '该模型') + '」？\n接口地址与 API Key 会一并移除，删除后无法恢复。')) return;
    S.models = S.models.filter(x => x.id !== id);
    if (S.currentModelId === id) S.currentModelId = S.models.length ? S.models[0].id : null;
    if (S.profile.defaultModelId === id) S.profile.defaultModelId = S.currentModelId;
    if (!S.models.length) S.chatStatus = 'misconfigured';
    save(); renderPanel(); renderModelSelect(); renderBanners();
    toast('已删除');
    return;
  }

  /* ---- 联网能力（系统设置内） ---- */
  if (T.closest('#btnAddWeb')) { openWebForm(null); return; }
  if (T.closest('#btnTestWeb')) {
    // 对齐产品 webTest：需「当前且启用」的能力，否则提示
    const cur = (S.web.items || []).find(x => x.id === S.web.currentId);
    if (!cur || !cur.enabled) { toast('请先将一条启用的能力设为当前', true); return; }
    const btn = T.closest('#btnTestWeb');
    btn.disabled = true;
    const old = btn.innerHTML;
    btn.innerHTML = ico('loader-circle', 12) + ' 测试中…';
    setTimeout(() => {
      btn.disabled = false; btn.innerHTML = old;
      toast('连接正常 · 3 条结果 · ' + (180 + Math.floor(Math.random() * 400)) + 'ms');
    }, 800);
    return;
  }
  const webUse = T.closest('[data-web-use]');
  if (webUse) { S.web.currentId = +webUse.dataset.webUse; save(); renderPanel(); toast('已设为当前能力'); return; }
  // 启停开关（FR-63：单条能力可停用；只有当前且启用且配置完整，联网才实际可用）
  const webTg = T.closest('[data-web-toggle]');
  if (webTg && !webTg.disabled) {
    const w = (S.web.items || []).find(x => x.id === +webTg.dataset.webToggle);
    if (w) {
      w.enabled = !w.enabled;
      save(); renderPanel();
      toast('已更新启用状态');
    }
    return;
  }
  const webEdit = T.closest('[data-web-edit]');
  if (webEdit) { openWebForm(+webEdit.dataset.webEdit); return; }
  const webDel = T.closest('[data-web-del]');
  if (webDel) {
    const id = +webDel.dataset.webDel;
    const w = (S.web.items || []).find(x => x.id === id);
    if (!confirm('删除「' + (w ? w.provider : '') + '」？\n其 API Key 与端点会一并移除，删除后无法恢复。')) return;
    S.web.items = S.web.items.filter(x => x.id !== id);
    if (S.web.currentId === id) S.web.currentId = S.web.items.length ? S.web.items[0].id : null;
    save(); renderPanel(); toast('已删除'); return;
  }
  const dictDel = T.closest('[data-dict-del]');
  if (dictDel) {
    S.searchDict.splice(+dictDel.dataset.dictDel, 1);
    save(); renderPanel(); return;
  }
  if (T.closest('#btnDictAdd')) { addDictWord(); return; }

  /* ---- 偏好设置：主题 ---- */
  if (T.closest('[data-theme-del]')) {
    const id = T.closest('[data-theme-del]').dataset.themeDel;
    if (!confirm('删除这个自定义主题？')) return;
    deleteCustomTheme(id);
    save(); applyTheme(); renderPanel();
    toast('已删除主题');
    return;
  }
  if (T.closest('[data-theme-new]')) {
    const name = prompt('新主题名称（仅显示用）：', '我的主题');
    if (name === null) return;
    createCustomTheme(name.trim() || '未命名');
    save(); applyTheme(); renderPanel();
    toast('已创建并切换到「' + activeName() + '」');
    return;
  }
  if (T.closest('[data-theme-pick]')) {
    S.profile.theme = T.closest('[data-theme-pick]').dataset.themePick;
    save(); applyTheme(); renderPanel();
    return;
  }

  /* ---- 个人信息 / 系统设置 ---- */
  if (T.closest('#avatarPrev')) { $('#avatarInput').click(); return; } // 点大头像即选图
  if (T.closest('#btnPickAvatar')) { $('#avatarInput').click(); return; }
  if (T.closest('#btnClearAvatar')) {
    S.profile.avatar = null;
    save(); renderTop(); renderPanel();
    toast('已清除头像');
    return;
  }
  if (T.closest('#btnPickDir')) {
    // 原型无真实目录对话框：模拟选择；换目录前 warn 确认（对齐产品 settings.switchDir*）
    const dir = 'D:\\KnoteData';
    const old = S.profile.dataDir || '';
    if (old && old !== dir) {
      if (!confirm('切换数据目录\n\n当前：' + old + '\n切换到：' + dir +
          '\n\n若目标目录已有数据，将直接使用那里的数据；原目录数据保留不动。\n\n（切换 / 取消）')) return;
    }
    S.profile.dataDir = dir;
    save(); refreshDirGate(); renderPanel();
    toast('数据目录已切换');
    return;
  }
  if (T.closest('#btnSavePersonal')) {
    S.profile.name = ($('#pfName').value || '').trim();
    const lang = $('#pfLang').value;
    // FR-42：四语白名单，杜绝 zh-TW 之类非法值
    S.profile.lang = LANGS.some(l => l[0] === lang) ? lang : 'zh-CN';
    save(); renderTop(); renderPanel();
    toast('个人信息已保存');
    return;
  }
  if (T.closest('#btnSaveSettings')) {
    S.profile.dataDir = $('#setDataDir').value.trim();
    const v = $('#setDefaultModel').value;
    S.profile.defaultModelId = v ? +v : null;
    if (S.profile.defaultModelId && !S.currentModelId) S.currentModelId = S.profile.defaultModelId;
    // FR-50：请求超时（夹取范围对齐产品 SettingsPanel 的 5–300 秒）
    const to = parseInt($('#setLlmTimeout').value, 10);
    S.profile.llmTimeout = (isFinite(to) ? Math.min(300, Math.max(5, Math.round(to))) : 60);
    // FR-63：联网全局项
    S.web.confirmBeforeWeb = $('#setConfirmWeb').checked;
    const wv = $('#setCurrentWeb').value;
    S.web.currentId = wv ? +wv : null;
    const mr = parseInt($('#setMaxRounds').value, 10);
    S.web.maxRounds = (isFinite(mr) && mr >= 1 && mr <= 6) ? mr : 3;
    save(); refreshDirGate(); renderTop(); renderPanel();
    toast('设置已保存到本地');
    return;
  }

  /* ---- 横幅动作 ---- */
  if (T.closest('[data-dismiss-banner]')) {
    $('#offlineBanner').dataset.dismissed = '1';
    renderBanners(); return;
  }
  if (T.closest('[data-retry-status]')) {
    const btn = T.closest('[data-retry-status]');
    // 无模型：提示并跳模型管理（对齐产品 OfflineBanner.retry）
    if (!curModel()) {
      toast('还没有配置模型，请先添加', true);
      openTab({ kind: 'models' });
      save(); renderTabs(); renderPanel();
      return;
    }
    // 有模型：busy 态「测试中…」→ 模拟 modelTest 成功广播 online
    btn.disabled = true;
    btn.textContent = '测试中…';
    setTimeout(() => {
      S.chatStatus = 'online';
      $('#offlineBanner').dataset.dismissed = '';
      save(); renderBanners(); syncSend();
      toast('连接恢复 · ' + (200 + Math.floor(Math.random() * 500)) + 'ms');
    }, 700);
    return;
  }

  /* ---- 消息气泡里的 reasoning 折叠 / 联网结果入口 ---- */
  if (T.closest('[data-reasoning-toggle]')) {
    const box = T.closest('.reasoning');
    if (box) {
      const open = !box.classList.contains('open');
      // 流式中的那条由 stream.reasoningOpen 维持；已落定的直接改 DOM
      if (stream.active) stream.reasoningOpen = open;
      box.classList.toggle('open', open);
      const body = box.querySelector('.reasoning-body');
      const tail = box.querySelector('.reasoning-tail');
      if (open) {
        if (!body) {
          const m = findMsgByReasoning(box);
          const d = document.createElement('div');
          d.className = 'reasoning-body';
          d.textContent = m ? (m.reasoning || stream.reasoning || '') : '';
          box.appendChild(d);
        } else body.style.display = '';
        if (tail) tail.style.display = 'none';
      } else {
        if (body) body.style.display = 'none';
        if (tail) tail.style.display = '';
      }
    }
    return;
  }
  const openWeb = T.closest('[data-open-web]');
  if (openWeb) {
    const msgId = +openWeb.dataset.openWeb;
    const conv = curConv();
    const m = conv && conv.messages.find(x => x.id === msgId);
    if (m && m.web) {
      const id = openTab({ kind: 'webresult', query: m.web.query, msgId: msgId });
      const tab = S.tabs.find(t => t.id === id);
      if (tab) tab.web = m.web;
      save(); renderTabs(); renderPanel();
    }
    return;
  }
});

/** 从 reasoning 块反查它所属的消息（用于展开时取全文） */
function findMsgByReasoning(box) {
  const bubble = box.closest('.bubble');
  if (!bubble) return null;
  const msgEl = bubble.closest('.msg');
  if (!msgEl) return null;
  const idx = Array.from($('#messages').children).indexOf(msgEl);
  const conv = curConv();
  return conv ? conv.messages[idx] : null;
}

/** 锁定 / 解锁（FR-60 / FR-60a：解锁需二次确认；产品成功态无 toast，确认框即反馈） */
function handleLock(kind, id) {
  if (S.readonly) { toast('当前是只读模式，不能改动', true); return; }
  const o = findObject(kind, id);
  if (!o) return;
  if (o.locked) {
    if (!unlockWithConfirm(kind, id, o.title)) return;
  } else {
    setLock(kind, id, true);
  }
  save(); renderData();
}

/**
 * 删除 = 移入回收站（FR-62）。
 *
 * **不弹二次确认**（FR-39 / ER-04）：对象删除追求操作效率，代价由回收站承担——
 * 删除即可恢复。只有「彻底删除」才需危险色二次确认（FR-62b）。
 */
function handleDelete(kind, id) {
  if (S.readonly) { toast('当前是只读模式，不能删除', true); return; }
  const o = findObject(kind, id);
  if (!o) return;
  if (o.locked) { toast('ITEM_LOCKED：已锁定，解锁后才能删除', true); return; }
  if (moveToTrash(kind, id)) {
    save(); renderData();
    toast('已删除「' + (o.title || '') + '」· 可在回收站恢复');
  }
}

/** 编辑器保存（记事 / 随笔共用） */
function saveEditor() {
  const tab = activeTab();
  if (!tab) return;
  if (S.readonly) { toast('当前是只读模式，不能保存', true); return; }
  const isNote = tab.kind === 'noteedit';
  const kind = isNote ? 'notes' : 'essays';
  const title = ($('#edTitle').value || '').trim();
  const bodyEl = $('#edBody');
  const body = bodyEl ? bodyEl.value : '';
  if (!title) { toast('请先填标题', true); return; }
  const id = tabItemId(tab);
  if (id == null) {
    // 新建：落库后把页签绑定到这条（itemId），避免再次保存又新建一条
    const nid = newId();
    if (isNote) S.notes.unshift({ id: nid, title, content: body, updated: Date.now(), locked: false });
    else S.essays.unshift({ id: nid, title, body, updated: Date.now(), locked: false });
    tab.itemId = nid;
  } else {
    const o = findObject(kind, id);
    if (!o) { toast('这条内容已不在册', true); return; }
    if (o.locked) { toast('ITEM_LOCKED：已锁定，不能保存', true); return; }
    o.title = title;
    if (isNote) o.content = body; else o.body = body;
    o.updated = Date.now();
  }
  tab.dirty = false;
  tab.stale = false;
  tab.title = title;
  save(); renderTabs(); renderPanel();
  toast('已保存');
}

/**
 * 添加搜索词表条目（对齐产品 SettingsPanel.addDictWords）：
 * 支持一次粘贴多个，按 空格 / 逗号 / 顿号 / 分号 / 换行 分隔；Set 去重后规范化落库。
 */
function addDictWord() {
  const inp = $('#dictInput');
  if (!inp) return;
  const parts = inp.value.split(/[\s,，、;；\n]+/).map(s => s.trim()).filter(Boolean);
  if (parts.length === 0) return;
  const before = (S.searchDict || []).length;
  S.searchDict = normalizeDict([...(S.searchDict || []), ...parts]);
  const added = S.searchDict.length - before;
  inp.value = '';
  save(); renderPanel(); renderTabs();
  if (added === 0) toast('这些词已在词表里', true);
  else if (added < parts.length) toast('已添加 ' + added + ' 个（其余为重复或超长已忽略）');
  else toast('已添加 ' + added + ' 个词条');
  // 重渲染后重新聚焦，便于连续录入
  const ni = $('#dictInput');
  if (ni) ni.focus();
}

/* ---- 页签内容内的非点击事件（取色器、头像文件、词表回车） ---- */
$('#tabContent').addEventListener('change', e => {
  const ci = e.target.closest('[data-seed]');
  if (ci) {
    const t = currentCustomTheme();
    if (!t) { toast('请先新建或选中一个自定义主题', true); return; }
    t.seeds[ci.dataset.seed] = ci.value;
    save(); applyTheme();
    return;
  }
  if (e.target.id === 'avatarInput') {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) { toast('图片过大，请换一张', true); return; }
    const r = new FileReader();
    r.onload = () => openCropper(String(r.result));
    r.readAsDataURL(f);
    e.target.value = '';
  }
});
$('#tabContent').addEventListener('keydown', e => {
  if (e.target.id === 'dictInput' && e.key === 'Enter') { e.preventDefault(); addDictWord(); }
});
// 添加按钮随输入启用/禁用（对齐产品 !dictDraft().trim() 禁用；ro/满额保持禁用）
$('#tabContent').addEventListener('input', e => {
  if (e.target.id !== 'dictInput') return;
  const b = $('#btnDictAdd');
  if (!b) return;
  b.disabled = S.readonly || (S.searchDict || []).length >= DICT_MAX || !e.target.value.trim();
});

/* ==================================================================
   日程抽屉：保存
   ================================================================== */
$('#btnSaveSch').addEventListener('click', () => {
  if (S.readonly) { toast('当前是只读模式，不能保存', true); return; }
  const title = ($('#sdName').value || '').trim();
  const day = $('#sdDay').value;
  const time = ($('#sdTime').value || '').slice(0, 5);
  const detail = $('#sdDetail').value || '';
  if (!title) { toast('请填写标题', true); return; }
  if (!isIsoDay(day)) { toast('请选择日期', true); return; }
  if (!isHhmm(time)) { toast('请选择时间', true); return; }
  if (drawerSchId === 'new') {
    S.schedule.push({ id: newId(), day, time, title, detail, done: false, locked: false });
    toast('已新建日程');
  } else {
    const s = S.schedule.find(x => x.id === drawerSchId);
    if (!s) { toast('这条日程已不在册', true); return; }
    if (s.locked) { toast('ITEM_LOCKED：已锁定，不能保存', true); return; }
    Object.assign(s, { day, time, title, detail });
    toast('已保存');
  }
  drawerBaseline = schFormSnapshot();
  drawerSchId = null;
  closeDrawer('mSchDrawer');
  save(); renderData();
});

/* 详情抽屉里的「完成/取消完成」 */
$('#svFoot').addEventListener('click', e => {
  const b = e.target.closest('[data-detail-done]');
  if (!b || b.disabled) return;
  const id = +b.dataset.detailDone;
  const s = S.schedule.find(x => x.id === id);
  if (!s) return;
  if (s.locked) { toast('ITEM_LOCKED：已锁定，不能切换完成态', true); return; }
  toggleDone(id);
  save(); renderSchDetail(); renderData();
});

/* ==================================================================
   初始化
   ================================================================== */
/** 首次运行目录门（FR-48）：未设置 dataDir 时阻断主交互 */
function refreshDirGate() {
  const gate = $('#dirGate');
  if (!gate) return;
  gate.classList.toggle('open', !S.profile.dataDir);
}
$('#btnGatePick').addEventListener('click', () => {
  // 原型无真实目录对话框：模拟选择
  S.profile.dataDir = 'D:\\KnoteData';
  save(); refreshDirGate(); renderPanel();
  toast('数据目录已设置');
});

function init() {
  if (!localStorage.getItem(LS_KEY)) save();
  migrateLegacyThemes();
  save();
  // 恢复后让 tabSeq 越过已有 id，避免新页签 id 冲突
  tabSeq = S.tabs.reduce((mx, t) => Math.max(mx, +t.id || 0), 0) + 1;
  applyTheme();
  renderAll();
  refreshDirGate();
  syncSend();
  input.focus();
}
init();
