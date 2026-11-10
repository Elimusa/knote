import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const upstream = join(root, "..", "megalith", "src", "renderer");
const dest = join(root, "src");

if (!existsSync(upstream)) {
  throw new Error(`找不到上游渲染层：${upstream}`);
}

const KEEP = new Set(["ipc.ts", "tauri-api.ts", "index.html"]);

function copyTree(from, to) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const rel = relative(upstream, join(from, name)).replace(/\\/g, "/");
    if (KEEP.has(rel)) continue;
    const a = join(from, name);
    const b = join(to, name);
    if (statSync(a).isDirectory()) copyTree(a, b);
    else cpSync(a, b);
  }
}

function walk(dir, fn) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name === "preload" || entry.name === "shared") continue;
      walk(join(dir, entry.name), fn);
    } else if (/\.tsx?$/.test(entry.name)) {
      fn(join(dir, entry.name));
    }
  }
}

copyTree(upstream, dest);

let html = readFileSync(join(upstream, "index.html"), "utf8");
html = html
  .replace(/href="\.\/logo\.svg"/g, 'href="./src/logo.svg"')
  .replace(/href="\.\/styles\.css"/g, 'href="./src/styles.css"')
  .replace(/src="\.\/main\.tsx"/g, 'src="./src/main.tsx"')
  .replace(/^\s*<meta http-equiv="Content-Security-Policy"[^\n]*\n/m, "");
writeFileSync(join(root, "index.html"), html);

mkdirSync(join(dest, "preload"), { recursive: true });
mkdirSync(join(dest, "shared"), { recursive: true });
for (const f of ["types.ts", "index.d.ts"]) {
  cpSync(join(root, "..", "megalith", "src", "preload", f), join(dest, "preload", f));
}
for (const f of readdirSync(join(root, "..", "megalith", "src", "shared"))) {
  if (/\.ts$/.test(f)) {
    cpSync(join(root, "..", "megalith", "src", "shared", f), join(dest, "shared", f));
  }
}

let rewritten = 0;
walk(dest, (file) => {
  const relDir = relative(dest, dirname(file)).replace(/\\/g, "/");
  const depth = relDir === "" ? 0 : relDir.split("/").length;
  const prefix = depth === 0 ? "./" : "../".repeat(depth);
  const before = readFileSync(file, "utf8");
  const after = before.replace(/((?:\.\.\/|\.\/)+)(preload|shared)\//g, (_m, _ups, name) => prefix + name + "/");
  if (after !== before) {
    writeFileSync(file, after);
    rewritten++;
  }
});

const about = join(dest, "components", "panels", "AboutPanel.tsx");
let aboutSrc = readFileSync(about, "utf8");
aboutSrc = aboutSrc.replace(
  /^const STACK = \[.*\]$/m,
  "const STACK = ['Tauri 2', 'Rust', 'SolidJS', 'SQLite (rusqlite)', 'SQLite FTS5', 'jieba-rs', 'tracing']"
);
writeFileSync(about, aboutSrc);

const ERR_LINES = {
  "zh-CN.ts": "'err.MEGALITH_IPC_FAILED': '桌面端通信失败'",
  "en.ts": "'err.MEGALITH_IPC_FAILED': 'Desktop IPC call failed'",
  "fr.ts": "'err.MEGALITH_IPC_FAILED': 'Échec de la communication avec le backend'",
  "ru.ts": "'err.MEGALITH_IPC_FAILED': 'Ошибка связи с Rust-бэкендом'"
};
for (const [file, line] of Object.entries(ERR_LINES)) {
  const path = join(dest, "i18n", file);
  let src = readFileSync(path, "utf8");
  if (src.includes("MEGALITH_IPC_FAILED")) continue;
  src = src.replace(
    /^(\s*)'err\.MEGALITH_ATTACHMENT_INVALID':/m,
    (_m, indent) => indent + line + ",\n" + indent + "'err.MEGALITH_ATTACHMENT_INVALID':"
  );
  writeFileSync(path, src);
}

console.log(`[sync] renderer 已同步；重写导入 ${rewritten} 个文件`);
