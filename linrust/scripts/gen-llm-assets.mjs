import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const upstream = join(root, "..", "megalith", "src", "main", "llm");
const out = join(root, "src-tauri", "assets");
mkdirSync(out, { recursive: true });

function read(name) {
  const p = join(upstream, name);
  if (!existsSync(p)) throw new Error(`找不到上游文件：${p}`);
  return readFileSync(p, "utf8");
}

function evaluate(src, expr) {
  return new Function(`${src}\nreturn ${expr};`)();
}

const templates = {};
for (const [file, key] of [
  ["prompt.zh-CN.ts", "zh"],
  ["prompt.en.ts", "en"],
  ["prompt.fr.ts", "fr"],
  ["prompt.ru.ts", "ru"]
]) {
  const src = read(file);
  const m = /export const SYSTEM_TEMPLATE_\w+\s*=\s*`((?:\\[\s\S]|[^`\\])*)`;?/.exec(src);
  if (!m) throw new Error(`${file}: 找不到模板字面量`);
  const text = evaluate(`const T = \`${m[1]}\`;`, "T");
  templates[key] = text;
  writeFileSync(join(out, `prompt.${key}.txt`), text, "utf8");
}

{
  const src = read("texts.ts")
    .replace(/export type BodyKey =[\s\S]*?\n\n/, "")
    .split("/** 按 locale 取消息正文文案")[0]
    .replace(/^export /gm, "")
    .replace(/: Record<BodyKey, string>/g, "")
    .replace(/: BodyKey/g, "");
  const tables = evaluate(src, "{ ZH, EN, FR, RU }");
  const keys = Object.keys(tables.ZH);
  for (const k of ["EN", "FR", "RU"]) {
    for (const key of keys) {
      if (!(key in tables[k])) throw new Error(`texts.ts: ${k} 缺 ${key}`);
    }
  }
  writeFileSync(join(out, "texts.json"), JSON.stringify(tables, null, 2) + "\n", "utf8");
}

{
  const src = read("prompt.ts");
  const start = src.indexOf("function webBoundary(");
  const end = src.indexOf("export function buildSystemPrompt", start);
  if (start < 0 || end < 0) throw new Error("prompt.ts: 找不到 webBoundary");
  const body = src
    .slice(start, end)
    .replace("locale: string, webOn: boolean): string", "locale, webOn)");
  const fn = evaluate(body, "webBoundary");
  const boundary = {};
  for (const [key, locale] of [
    ["zh", "zh-CN"],
    ["en", "en-US"],
    ["fr", "fr-FR"],
    ["ru", "ru-RU"]
  ]) {
    boundary[key] = { off: fn(locale, false), on: fn(locale, true) };
  }
  writeFileSync(join(out, "web-boundary.json"), JSON.stringify(boundary, null, 2) + "\n", "utf8");
}

{
  const src = read("tools.ts");
  const take = (re, label) => {
    const m = re.exec(src);
    if (!m) throw new Error(`tools.ts: 找不到 ${label}`);
    return evaluate(`const A = ${m[1]};`, "A");
  };
  const tools = take(/export const TOOLS: LlmTool\[\] = (\[[\s\S]*?\n\])/, "TOOLS");
  const webTools = take(/const WEB_TOOLS: LlmTool\[\] = (\[[\s\S]*?\n\])/, "WEB_TOOLS");
  writeFileSync(
    join(out, "tools.json"),
    JSON.stringify({ tools, webTools }, null, 2) + "\n",
    "utf8"
  );
  console.log(`[assets] 模板 4 份、act/文案 ${Object.keys(JSON.parse(readFileSync(join(out, "texts.json"), "utf8")).ZH).length} 键、工具 ${tools.length}+${webTools.length} 个`);
}

console.log(`[assets] 已写入 ${out}`);
