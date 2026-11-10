/* ==================================================================
   日期时间工具（对齐 Electron 期 shared/datetime.ts）

   schedule.day 一律存 ISO（YYYY-MM-DD），显示层用 relDay() 相对化。
   notes/essays.updated 存时间戳（number），显示层用 relStamp()。

   纯 Date / Intl，无任何依赖，浏览器可直接用。
   ================================================================== */

/** Date → YYYY-MM-DD（本地时区，非 UTC，避免跨天偏移） */
function isoDay(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

/** 今天的 ISO 日期 */
function todayIso() { return isoDay(new Date()); }

/** 严格校验 YYYY-MM-DD */
function isIsoDay(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s); }

/** ISO 日期 → 当天 00:00 的 Date（本地时区）；非法返回 null */
function parseIsoDay(s) {
  if (!isIsoDay(s)) return null;
  const p = s.split('-');
  const dt = new Date(+p[0], +p[1] - 1, +p[2]);
  return isNaN(dt.getTime()) ? null : dt;
}

/** 两个 ISO 日期相差天数（b - a）；任一非法返回 null */
function dayDiff(aIso, bIso) {
  const a = parseIsoDay(aIso), b = parseIsoDay(bIso);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/**
 * 当前界面语言（i18n 就绪前的单一出处）。
 * 未支持的语言回落 zh-CN，避免 Intl 抛错或输出错乱。
 */
const SUPPORTED_LOCALES = ['zh-CN', 'en', 'fr', 'ru'];
function curLocale() {
  const l = (typeof S !== 'undefined' && S.profile && S.profile.lang) || 'zh-CN';
  return SUPPORTED_LOCALES.indexOf(l) >= 0 ? l : 'zh-CN';
}

/**
 * ISO 日期 → 按 locale 的相对/绝对显示。非 ISO（旧存档遗留的「明天」等）原样返回。
 *  - ±2 天内 → 相对词（今天/明天/后天…）
 *  - 未来 3~6 天 → 星期几（周日…）
 *  - 更早或更远 → 月日（11月5日 / Nov 5）
 */
function relDay(iso, today, locale) {
  today = today || todayIso();
  locale = locale || curLocale();
  const dt = parseIsoDay(iso);
  if (!dt) return iso;
  const diff = dayDiff(today, iso);
  if (diff === null) return iso;
  if (diff >= -2 && diff <= 2) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(diff, 'day');
  }
  if (diff > 2 && diff <= 6) {
    return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(dt);
  }
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(dt);
}

/** 时间戳 → HH:mm（本地） */
function hhmmOf(ts) {
  const d = new Date(ts);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

/** 时间戳 → 完整「YYYY-MM-DD HH:mm」（本地）。界面时间一律用这个，不省略年月日 */
function fullStamp(ts) {
  const d = new Date(ts);
  return isoDay(d) + ' ' + hhmmOf(ts);
}

/** 校验 HH:mm（24 小时制） */
function isHhmm(s) {
  if (!/^\d{2}:\d{2}$/.test(s)) return false;
  const p = s.split(':');
  const h = +p[0], m = +p[1];
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

/** 星期几全称（按 locale；zh-CN → 星期日…，en → Sunday…） */
function weekdayName(d, locale) {
  return new Intl.DateTimeFormat(locale || curLocale(), { weekday: 'long' }).format(d || new Date());
}

/** 星期几短名（日历表头之外的分组显示） */
function weekdayShort(d, locale) {
  return new Intl.DateTimeFormat(locale || curLocale(), { weekday: 'short' }).format(d || new Date());
}

/** 星期几单字（日历网格表头；zh-CN → 日/一/…，en → S/M/…） */
function weekdayNarrow(d, locale) {
  return new Intl.DateTimeFormat(locale || curLocale(), { weekday: 'narrow' }).format(d || new Date());
}

/** 月日（zh-CN → 11月5日，en → Nov 5） */
function monthDay(d, locale) {
  return new Intl.DateTimeFormat(locale || curLocale(), { month: 'short', day: 'numeric' }).format(d);
}

/** 年月（日历标题；zh-CN → 2026年11月，en → Nov 2026） */
function monthLabel(d, locale) {
  return new Intl.DateTimeFormat(locale || curLocale(), { year: 'numeric', month: 'short' }).format(d);
}

/** 完整日期 + 星期（首页头部）：组合两段 Intl 输出以还原「 · 」分隔符 */
function fullDayLabel(d, locale) {
  locale = locale || curLocale();
  d = d || new Date();
  const ymd = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }).format(d);
  return ymd + ' · ' + weekdayName(d, locale);
}

/**
 * 「刚刚」的多语言字面量。
 * demo 不移植产品的 2,671 行 i18n 词典（见需求文档 NFR-03 修订），
 * 界面文案仍为中文；此处只为日期格式化服务，故内置最小词表。
 */
const JUST_NOW = { 'zh-CN': '刚刚', en: 'just now', fr: 'à l’instant', ru: 'только что' };

/**
 * 时间戳 → 相对时间（列表「更新时间」列）。
 * 一分钟内「刚刚」，今天内「HH:mm」，今年内「M月D日」，跨年补年份。
 */
function relStamp(ts, locale) {
  locale = locale || curLocale();
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const mins = Math.floor((now.getTime() - ts) / 60000);
  if (mins < 1 && ts <= now.getTime()) return JUST_NOW[locale] || JUST_NOW['zh-CN'];
  if (isoDay(d) === isoDay(now)) return hhmmOf(ts);
  if (d.getFullYear() === now.getFullYear()) return monthDay(d, locale);
  return isoDay(d);
}

/** 相对 ISO 日的偏移（0=今天，1=明天，-1=昨天）；用于种子数据构造 */
function isoDayOffset(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return isoDay(d);
}
