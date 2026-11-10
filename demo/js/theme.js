/* ==================================================================
   主题：Seed → 派生（Map）两层模型
   借鉴 antd Design Token 思路：用户只调 Seed（设计意图），
   梯度色（Map）由算法派生，保证任意 Seed 组合下层级关系自洽。
   明暗不是两套手写色板，而是由背景基色亮度决定的派生方向。
   ================================================================== */

/* 取色器清单：直接编辑 Seed（设计意图），梯度由 deriveMap 全量重算。
   语义等级四分：消息 / 警告 / 错误 / 成功，各自独立可调 */
const SEED_PICKER_FIELDS = [
  ['bg', '全局背景'],
  ['text', '前景色'],
  ['border', '边框色'],
  ['primary', '主色 / 按钮'],
  ['info', '消息'],
  ['warn', '警告'],
  ['danger', '错误'],
  ['success', '成功']
];

/* 预设主题 = 一组命名 Seed */
const THEMES = [
  {
    id: 'dark', name: '深色',
    seeds: { primary: '#2f81f7', bg: '#0d1117', text: '#e6edf3', border: '#30363d', info: '#58a6ff', danger: '#f85149', success: '#3fb950', warn: '#d29922', radius: 8, reduceMotion: false }
  },
  {
    id: 'light', name: '浅色',
    seeds: { primary: '#0969da', bg: '#ffffff', text: '#1f2328', border: '#d0d7de', info: '#2188ff', danger: '#cf222e', success: '#1a7f37', warn: '#9a6700', radius: 8, reduceMotion: false }
  },
  {
    id: 'forest', name: '松烟',
    seeds: { primary: '#2ea36f', bg: '#0e1512', text: '#e3ede7', border: '#2e3d35', info: '#56d4dd', danger: '#f85149', success: '#56d364', warn: '#d29922', radius: 8, reduceMotion: false }
  },
  {
    id: 'dusk', name: '暮紫',
    seeds: { primary: '#8957e5', bg: '#12101a', text: '#ece8f4', border: '#352e46', info: '#79b8ff', danger: '#f85149', success: '#3fb950', warn: '#d29922', radius: 10, reduceMotion: false }
  }
];

/* 色卡取三样：背景 / 卡片底色（派生，口径同 deriveMap）/ 主色 */
function swatchOf(s) {
  const dark = lum(s.bg) < 128;
  return [s.bg, mix(s.bg, s.text, dark ? 0.09 : 0.07), s.primary];
}
THEMES.forEach(t => { t.swatch = swatchOf(t.seeds); });

/* ---------- 颜色工具 ---------- */
function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r, g, b) {
  const h = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return '#' + h(r) + h(g) + h(b);
}
function mix(a, b, t) {
  const ca = hexToRgb(a), cb = hexToRgb(b);
  if (!ca || !cb) return a;
  return rgbToHex(ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t);
}
function rgba(hex, alpha) {
  const c = hexToRgb(hex);
  return c ? 'rgba(' + c.join(',') + ',' + alpha + ')' : hex;
}
function lum(hex) {
  const c = hexToRgb(hex);
  return c ? 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] : 0;
}
function hueRotate(hex, deg) {
  const c = hexToRgb(hex);
  if (!c) return hex;
  let [r, g, b] = c.map(v => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0;
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  h = (h + deg + 360) % 360;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbToHex(f(0) * 255, f(8) * 255, f(4) * 255);
}

/* ---------- Seed → Map 派生 ---------- */
function deriveMap(s) {
  const dark = lum(s.bg) < 128;
  // 层级梯度朝固定方向（深→提亮、浅→压暗），与前景 seed 解耦：
  // 只改背景也能保持层级对比，不会因为前景未同步而扁平化
  const toward = dark ? '#ffffff' : '#000000';
  const t1 = dark ? 0.045 : 0.035;
  const t2 = dark ? 0.09 : 0.07;
  const t3 = dark ? 0.13 : 0.10;
  const r = Number(s.radius) || 0;
  return {
    '--bg': s.bg,
    '--bg-elev': mix(s.bg, toward, t1),
    '--bg-elev-2': mix(s.bg, toward, t2),
    '--bg-hover': mix(s.bg, toward, t3),
    '--border': s.border,
    '--border-soft': mix(s.border, s.bg, 0.45),
    '--text': s.text,
    '--text-muted': mix(s.text, s.bg, 0.42),
    '--text-dim': mix(s.text, s.bg, 0.6),
    '--accent': s.primary,
    '--accent-hover': mix(s.primary, dark ? '#ffffff' : '#000000', 0.16),
    '--accent-soft': rgba(s.primary, 0.15),
    '--accent-border': rgba(s.primary, 0.35),
    '--accent-glow': rgba(s.primary, 0.25),
    '--accent-2': hueRotate(s.primary, 45),
    '--danger': s.danger,
    '--success': s.success,
    '--warn': s.warn,
    '--info': s.info,
    '--warn-soft': rgba(s.warn, 0.07),
    '--warn-border': rgba(s.warn, 0.28),
    '--shadow': dark ? '0 8px 24px rgba(0,0,0,0.45)' : '0 8px 24px ' + rgba(s.text, 0.14),
    '--shadow-sm': dark ? '0 2px 8px rgba(0,0,0,0.3)' : '0 2px 8px ' + rgba(s.text, 0.1),
    '--radius': r + 'px',
    '--radius-sm': Math.max(2, r - 4) + 'px',
    '--radius-lg': r + 4 + 'px'
  };
}

/* ---------- 当前生效主题：预设 或 具名自定义 ---------- */
function presetSeeds(id) {
  const t = THEMES.find(x => x.id === id) || THEMES[0];
  return Object.assign({}, t.seeds);
}
function customTheme(id) {
  return (S.profile.customThemes || []).find(t => t.id === id) || null;
}
function isCustomTheme() {
  return !!customTheme(S.profile.theme);
}
function activeName() {
  const c = customTheme(S.profile.theme);
  if (c) return c.name;
  const t = THEMES.find(x => x.id === S.profile.theme);
  return t ? t.name : '深色';
}
function effectiveMap() {
  return deriveMap(activeSeeds());
}
/* 当前生效 Seed：预设 或 自定义主题的完整 Seed 集 */
function activeSeeds() {
  const c = customTheme(S.profile.theme);
  return c ? Object.assign({}, c.seeds) : presetSeeds(S.profile.theme);
}
/* 当前生效 Map 的快照（新建自定义主题的起点：从当前主题复制一份 Seed） */
function newThemeId() {
  let id = '';
  do {
    id = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  } while ((S.profile.customThemes || []).some(t => t.id === id) || THEMES.some(t => t.id === id));
  return id;
}
function createCustomTheme(name) {
  const id = newThemeId();
  const t = { id, name: name || '未命名', seeds: activeSeeds() };
  S.profile.customThemes = (S.profile.customThemes || []).concat([t]);
  S.profile.theme = id;
  return t;
}
function deleteCustomTheme(id) {
  S.profile.customThemes = (S.profile.customThemes || []).filter(t => t.id !== id);
  if (S.profile.theme === id) S.profile.theme = 'dark';
}
function currentCustomTheme() {
  return customTheme(S.profile.theme);
}

/* ---------- 应用主题：派生结果注入 :root，是唯一真源 ---------- */
function themeStyleEl() {
  let el = document.getElementById('knote-custom-theme');
  if (!el) {
    el = document.createElement('style');
    el.id = 'knote-custom-theme';
    document.head.appendChild(el);
  }
  return el;
}

function applyTheme() {
  const map = effectiveMap();
  const css = ':root{\n' + Object.entries(map).map(([k, v]) => '  ' + k + ': ' + v + ';').join('\n') + '\n}';
  const reduceMotion = !!activeSeeds().reduceMotion;
  themeStyleEl().textContent = reduceMotion
    ? css + '\n*,*::before,*::after{transition:none!important;animation:none!important}'
    : css;
  renderTop();
}

/* ---------- 旧存档迁移：overrides(Map 层)/单例字段 → 具名自定义主题的 Seed 集 ---------- */
function overridesToSeeds(baseId, ov) {
  const seeds = presetSeeds(baseId);
  if (ov['--bg']) seeds.bg = ov['--bg'];
  if (ov['--text']) seeds.text = ov['--text'];
  if (ov['--border']) seeds.border = ov['--border'];
  if (ov['--accent']) seeds.primary = ov['--accent'];
  ['info', 'warn', 'danger', 'success'].forEach(k => { if (ov['--' + k]) seeds[k] = ov['--' + k]; });
  return seeds;
}
function migrateLegacyThemes() {
  const p = S.profile;
  if (!Array.isArray(p.customThemes)) p.customThemes = [];
  p.customThemes = p.customThemes.map(t => {
    if (t && t.seeds) return t;
    return {
      id: (t && t.id) || newThemeId(),
      name: (t && t.name) || '自定义',
      seeds: overridesToSeeds(t && t.base ? t.base : 'dark', (t && t.overrides) || {})
    };
  });
  const legacyOv = p.overrides || p.customColors || p.seedOverrides;
  if (legacyOv && Object.keys(legacyOv).length) {
    const baseOk = THEMES.some(x => x.id === p.theme) ? p.theme : 'dark';
    const t = { id: newThemeId(), name: '自定义', seeds: overridesToSeeds(baseOk, legacyOv) };
    p.customThemes.push(t);
    p.theme = t.id;
  }
  delete p.overrides; delete p.customColors; delete p.seedOverrides;
}

/* 读取某个 CSS 变量的当前计算值（取色器初值用） */
function readVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

