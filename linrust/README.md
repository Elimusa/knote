# linrust — Knote 的 Rust 实现（Tauri 2）

> **Tauri 2 + rusqlite** 纯 Rust 后端，是仓库中唯一的实现。
> 渲染层（SolidJS）最初从已删除的 Electron 实现（megalith）整体同步而来，
> 两栏布局、页签体系、15 个面板、四语 i18n、Daucus 弹窗、Tiptap/Mermaid 双编辑器、
> Seed 派生主题全部保留，渲染层只改一处 IPC 接缝。
> 当前架构见 [rdoc/architecture/架构总览.md](../rdoc/architecture/架构总览.md) 与
> [技术架构.md](../rdoc/architecture/技术架构.md)；变更脉络见 `../changelogs/`。

## 当前状态

- ✅ **xr00 骨架 + xr02 界面复刻 + xr01 本地数据层 + xr03 LLM 层 + xr04 联网层 + xr05 发布验收全部完成**
- ✅ **xr05 发布验收完成**：`npm run tauri build` 产出 NSIS / MSI 两种安装包；静默安装 →
  注册表 / 开始菜单 / 文件落位 → 启动后窗口标题实测为 `Knote` → 同版本重装与
  旧版本升级识别 → 静默卸载并清理干净，全部通过（详见下文「发布」）
- ✅ 界面 1:1 复刻 Electron 期渲染层：Vite 8 + SolidJS；`npm run typecheck` /
  `npm run build` 通过；无头浏览器实测两栏布局、首页日历、功能入口、主题与四语词典
- ✅ Rust 后端：`cargo check --all-targets`（零 warning）/ `cargo build` /
  `cargo test`（40 个回归测试）通过
- ✅ IPC 契约对齐：`IpcResult<T>` 统一返回、`MEGALITH_*` 错误码、事件通道名不变
- ✅ **本地数据层全量落地**：源文件是唯一真相，`.index/index.db` 只是可重建的
  FTS5 派生索引；现有 megalith 数据目录可直接打开读出（`cargo test` 已覆盖）
- ✅ **对话闭环可用**：`chatSend` 立即返回 `ChatStart`，Rust 侧跑有界 agentic loop，
  经 `chat:chunk` / `chat:reasoning` / `chat:act` / `chat:webConfirm` / `chat:done` /
  `chat:error` 推送，正文与 act 行流式回填到 `conversations/<id>.json`；
  13 个白名单工具（11 本地 + 2 联网）写的是同一份源文件
- ✅ **联网能力可用**：Tavily / Brave / 博查 / 智谱、网页正文抓取与编码识别、SSRF 全链路
  防护、`confirmBeforeWeb` 询问、外链打开与连通性测试
- ✅ `MegalithApi` 的 61 个方法**已无占位实现**：54 个直连 Rust command（后端注册 55 条）、
  7 个按原通道名订阅 Tauri 事件
- ⚠️ **仍未覆盖**：真实模型服务商与真实 API Key 的端到端调用（当前只有本机 mock
  HTTP 集成测试）、macOS / Linux 安装包（需各自平台构建）。发布前不要宣称「全平台全面验收」

> 与上游有意保留的两处实现差异（不影响 IPC 契约）：system prompt 的时区名由
> `Intl` 的 `Asia/Shanghai` 改为 `UTC+08:00`；网页正文提取用等价扫描器代替
> `node-html-parser`。详见迁移方案 §4.4。

## 目录结构（对齐 Tauri 官方布局）

```
linrust/
├── README.md
├── package.json                # Vite + SolidJS + Tiptap/mermaid 依赖；dev/build/typecheck/sync:renderer/tauri
├── package-lock.json
├── vite.config.ts              # solid() 插件；dev 127.0.0.1:1420；build → dist/
├── tsconfig.json               # 渲染层 typecheck（jsxImportSource: solid-js）
├── index.html                  # Vite 入口（官方布局），指向 ./src/main.tsx / styles.css / logo.svg
├── src/                        # 自 Electron 期渲染层整体同步，界面 1:1 复刻
│   ├── main.tsx / App.tsx / store.ts / i18n.ts / theme.ts / icon.tsx / styles.css / logo.svg
│   ├── components/             # 14 个组件 + panels/ 15 个面板
│   ├── daucus/                 # 自研弹窗 / 轻提示组件库
│   ├── editor/                 # Tiptap + Mermaid 编辑器与扩展
│   ├── i18n/                   # zh-CN / en / fr / ru 四语词典
│   ├── ipc.ts                  # 唯一手工改动点：api() 返回 Tauri 版 MegalithApi
│   ├── tauri-api.ts            # 移植层新增：invoke(cmd,{req})/listen 实现完整 MegalithApi
│   ├── preload/                # 纯类型契约 types.ts / index.d.ts（复制自 megalith）
│   └── shared/                 # 纯函数 datetime / mdtext / act / iconsvg（复制自 megalith）
├── scripts/sync-renderer.mjs   # 从 megalith 同步渲染层 + 确定性改写（幂等）
├── scripts/gen-llm-assets.mjs  # 自 Electron 期 llm 模块逐字抽取静态文案资产
├── dist/                       # vite build 产物（frontendDist 指向这里，已 gitignore）
└── src-tauri/                  # Rust crate
    ├── Cargo.toml
    ├── tauri.conf.json         # frontendDist → ../dist；devUrl → 127.0.0.1:1420
    ├── capabilities/default.json   # v2 权限声明（core:default + dialog:default）
    ├── icons/                      # 由 megalith/resources/icon.svg 栅格化生成
    ├── assets/                     # 4 语 prompt / texts.json / tools.json / web-boundary.json
    └── src/
        ├── main.rs             # 桌面薄入口（官方约定勿改）
        ├── lib.rs              # run() 装配 + invoke_handler + 移动端入口点
        ├── error.rs            # AppError + MEGALITH_* 错误码
        ├── ipc.rs              # IpcResult<T> 统一返回
        ├── files.rs            # 源文件层：路径表 / 原子写 / JSON / md front matter
        ├── attachments.rs      # F06 附件内容寻址（sha256 前 16 位）
        ├── db.rs               # 派生索引：FTS5 + jieba 分词 + 重建判定
        ├── tokenizer.rs        # jieba 单例（含自定义词表注入）
        ├── repos.rs            # 仓储层：只读守卫 / 锁 / 回收站 / 所有实体 CRUD / AI 快照
        ├── state.rs            # 固定层指针 + 用户库生命周期 + 只读版本守卫
        ├── chatstate.rs        # AI 可用性状态机 + 取消信号 + 联网前询问回传
        ├── llm/                # types/sse/client/adapters/prompt/texts/expand/tools/chat
        ├── web/                # ssrf/providers/search/fetch
        ├── commands.rs         # IPC 命令层（55 条，统一 req: Value）
        └── tests.rs            # 无界面回归测试（数据层 + 对话持久化）
```

> 为什么需要 `dist/`：`frontendDist` 指向的目录会被整体递归嵌入二进制，不能指向工程根
> （会连 `src-tauri/target/` 一起吞）。xr00 的临时复制脚本已在 xr02 退位，由 `vite build` 接替。

### 界面同步（不要手改 `src/` 里的界面文件）

```bash
npm run sync:renderer      # = node scripts/sync-renderer.mjs
```

脚本从 Electron 期渲染层目录复制全部源码，做四件确定性改写，重复运行幂等：

1. `index.html` 落到工程根并改写三个资源路径；移除 HTML 内静态 CSP（统一由 Tauri config 注入）
2. 复制 `preload/types.ts`、`index.d.ts` 与 `shared/*.ts`
3. 按文件相对 `src/` 的深度重算指向 `preload/` / `shared/` 的导入前缀
4. 关于页技术栈标签改成 Tauri/Rust；四语词典补 `err.MEGALITH_IPC_FAILED` 一个错误码

`ipc.ts` 与 `tauri-api.ts` 都在 KEEP 列表里不被覆盖。

> **分支说明**：本分支（rust）不含 `megalith/`（留在 master），`npm run sync:renderer`
> 在本分支不可用；本分支直接改 `src/`，改完跑 `npm run typecheck` 与 `cargo test` 验证。

## 环境要求

- Node ≥ 22.12（Vite 8 要求；本机 22.22.2）
- Rust（MSVC 工具链）：`rustup default stable-x86_64-pc-windows-msvc`
- VS Build Tools 2022（含 C++ 桌面开发负载）
- WebView2 运行时（Win10/11 一般已预装）

## 常用命令

```bash
npm install                 # 首次拉依赖（约 240 个包）
npm run typecheck           # tsc --noEmit，检查渲染层 + 契约类型
npm run build               # vite build → dist/
npm run sync:renderer       # 从 megalith 同步界面

cd src-tauri
cargo check                 # 快速类型检查（增量秒级；冷编译约 20 分钟属正常）
cargo build                 # 完整构建（含 MSVC 链接验证；先确保 dist/ 最新）
cargo test                  # 40 个回归测试，不启动 WebView（含本机 mock HTTP 集成测试）
cargo run                   # 启动应用（数据写入 %APPDATA%/com.knote.linrust/）
```

> `cargo test` 不启动 WebView、不依赖外部服务：5 个无界面数据层测试在临时目录驱动
> 仓储层（md 往返、按 megalith 格式手写源目录后重开读出、全实体 CRUD / 锁 / 回收站、
> jieba 中文两字词检索、key 掩码、附件去重回读、只读守卫、对话消息落库与流式回填），
> 30 个模块内单测覆盖 SSE / 两协议 / prompt / 工具 / 状态机 / SSRF / 正文提取，
> 另 5 个 `nettests` 起本机 mock HTTP server，让 reqwest **真的发 TCP 请求**：
> SSE 跨 UTF-8 边界分块、`[DONE]` 后 flush、只带 `event:` 行的 /responses 流、
> 401/404/429 错误码映射、博查响应归一化，以及同一本机地址对 `fetch_url`
> 必须被 `WEB_BLOCKED` 拒绝。
> 静态文案资产若上游改过，先跑 `node scripts/gen-llm-assets.mjs` 再编译。

## 开发模式（dev）

```bash
npm run tauri dev
```

一条命令拉起完整开发循环：

1. `beforeDevCommand` → `npm run dev`：Vite dev server 固定在 `http://127.0.0.1:1420`
   （显式 IPv4，避开 `localhost` 被解析成 `::1` 连不上的问题）
2. `devUrl` → WebView 从该地址加载页面，**前端改动走 Vite HMR 自动热更新**
   （`app.security.csp` 已放行该地址的 `ws:` 连接）
3. Tauri CLI 监视 `src-tauri/`：Rust 代码改动自动重编译并重启应用
4. `F12` / 右键「检查」打开 WebView2 DevTools；Rust 日志落盘
   `%APPDATA%/com.knote.linrust/Knote.log.*`

只想快速看静态产物、不走 dev server：`npm run build && cd src-tauri && cargo run`。

## IPC 桥（`src/tauri-api.ts`）

`megalith` 的 `src/renderer/ipc.ts` 只有一行 `return window.megalith`（Electron
contextBridge）。本工程改成 `return tauriApi`，下游 store / 面板 / 组件零改动。
`tauri-api.ts` 用 `@tauri-apps/api` 的 `invoke` / `listen` 完整实现 `MegalithApi`。
**所有本地调用统一 `invoke(cmd, { req })`**，Rust 侧 `fn cmd(state, req: Value)`：
入参/出参的 JSON 形状与 `preload/types.ts` 逐字段对齐，命令层只做透传，业务与
强制点（只读守卫、锁、回收站）全在 `repos.rs`。

| 档 | 接口 | 行为 |
|---|---|---|
| A 真实 command（54 个） | 系统指针 / 数据 CRUD / 锁与回收站 / 对话与消息 / profile / models / web / 词表 / 附件 / 目录选择 / 检索 / 状态 / 诊断，以及 `chatSend` / `chatStop` / `modelTest` / `webTest` / `webOpenExternal` / `webConfirmReply` | 直连 Rust command（后端共注册 55 条），写用户数据目录的源文件；模型与联网请求由 Rust 侧 `reqwest` 发出，不经 WebView |

7 个流式事件按原通道名注册真实 `listen`（`chat:chunk` / `chat:reasoning` / `chat:act` /
`chat:webConfirm` / `chat:done` / `chat:error` / `chat:status`）；Rust 侧已用
`app.emit(channel, payload)` 推送，前端无需再改。

`MegalithApi` 共 61 个方法：**54 个走 command + 7 个事件订阅，已无任何占位实现**
（`MEGALITH_NOT_IMPLEMENTED` 与对应四语错误键均已删除）。其中 `onChatStatus` 与命令
`chatStatusGet` 配套；目录选择 `pickDir` 由 Rust 的 `tauri-plugin-dialog` 直接弹系统
对话框，取消返回 `{ dir: null }`。

### 对话与联网的后端链路

`chatSend` 一次加锁取齐 `LlmSnapshot`（历史 / 数据摘要 / 当前模型 / web 配置），落用户
消息与 AI 空占位后**立即返回**，再由 `tauri::async_runtime::spawn` 后台跑
`llm::chat::run_chat`：reqwest 流式 → 两协议适配器归一事件 → 工具执行 → 观测回灌 →
收尾落库。`chatStop` 用 `tokio::watch` 中断整条链路；`confirmBeforeWeb` 用 `oneshot`
等待用户回传，一批工具调用只问一次。四语 system prompt 与落库正文文案由
`gen-llm-assets.mjs` 从 Electron 期 llm 模块逐字抽取后 `include_str!` 编译进二进制，
不手抄、不漂移。

## 发布（打包安装程序）

Tauri CLI 已装为 devDependency（`npm run tauri` → `@tauri-apps/cli`），无需全局安装。

```bash
# 发布构建 + 打包安装程序（自动执行 beforeBuildCommand: npm run build）
npm run tauri build

# 只想跑 release 构建不出安装包
npm run tauri build -- --no-bundle
# 或： cd src-tauri && cargo build --release
```

产物位置（按 `tauri.conf.json > bundle.targets` 配置为 `nsis` + `msi`）：

```
src-tauri/target/release/
├── Knote.exe                        # 绿色单文件（WebView2 依赖系统自带）
└── bundle/
    ├── nsis/Knote_0.1.0_x64-setup.exe   # NSIS 安装程序（8.15 MiB）
    └── msi/Knote_0.1.0_x64_en-US.msi    # MSI 安装包（9.97 MiB）
```

> 首次出包会从 GitHub Releases 下载 NSIS 3.13 / WiX 3.14 / `nsis_tauri_utils.dll`，
> 缓存在 `%LOCALAPPDATA%\tauri\{NSIS,WixTools314}`；网络抖动会直接导致打包失败，
> 重跑即可（工具已缓存后离线也能出包）。必要时可用
> `TAURI_BUNDLER_TOOLS_GITHUB_MIRROR` / `TAURI_BUNDLER_TOOLS_GITHUB_MIRROR_TEMPLATE`
> 换镜像，或开启 `bundle.useLocalToolsDir` 把工具缓存进 `target/.tauri/`。

### xr05 验收记录（2026-11-06，Windows x64）

| 检查 | 结果 |
|---|---|
| `npm run tauri build`（含 `beforeBuildCommand` Vite） | 通过，`Knote.exe` 21,173,760 B；NSIS + MSI 两种包均产出 |
| 用户可见命名 | PE 版本信息 `ProductName=Knote` / `0.1.0`；生成的 `installer.nsi` 中 `PRODUCTNAME`、`MAINBINARYNAME`、`DisplayName`、`OutFile` 均为 `Knote`；WiX `Product Name="Knote"`、开始菜单快捷方式 `Knote.lnk`；页面 `<title>Knote</title>`。`linrust` 只出现在构建期源路径与 `bundle.identifier` 中 |
| NSIS 静默安装（`/S /D=<临时目录>`） | 退出码 0；落位 `Knote.exe` + `uninstall.exe`；`HKCU\...\Uninstall\Knote` 写入 `DisplayName=Knote` / `DisplayVersion=0.1.0` / `MainBinaryName=Knote.exe`；开始菜单生成 `Knote.lnk` |
| 实机启动 | 安装后的 `Knote.exe` 启动后存活，`EnumWindows` 实测主窗口标题为 `Knote`（无内部代号后缀） |
| 升级识别 | 同版本重装：退出码 0、版本仍 `0.1.0`、卸载项仍 1 条；模拟旧版 `0.0.9` 再装：升级到 `0.1.0`、无重复卸载项、文件数不变；生成的 NSIS 脚本含 `FindWixInstall` / `PageReinstall` / `SemverCompare`（含 WiX 与 NSIS 互认） |
| MSI 载荷 | `msiexec /a ... /qn TARGETDIR=<临时目录>` 管理安装退出码 0，解出 `PFiles/Knote/Knote.exe`（21,173,760 B）；MSI 为 `InstallScope=perMachine`，真机安装需管理员权限，本次只做载荷校验 |
| 静默卸载与清理 | 退出码 0；`Knote.exe` 被删除、卸载注册表项消失、开始菜单快捷方式消失；临时目录与 MSI 解包产物已清理 |
| 已知无害告警 | NSIS `warning 6040: LangString "choowHowToInstall" ...`（Tauri 模板自带拼写兼容项）；WiX `LGHT1076` ICE03/ICE40/ICE57/ICE61 四条模板级告警。均不影响安装与运行 |

**两个包的主程序哈希不同是预期行为**：Tauri 出包时会按 bundle 类型给二进制打上
类型信息（供 updater 识别），因此 `target/release/Knote.exe`、NSIS 内嵌副本、MSI
内嵌副本三者 sha256 各不相同，不是产物损坏。

**与 Electron 版安装策略的差异（有意保留，需产品侧确认）**：

1. 产物命名：`megalith/electron-builder.yml` 的 `artifactName: Knote-${version}-${arch}.${ext}`
   产出 `Knote-0.1.0-x64.exe`；Tauri 固定为 `Knote_0.1.0_x64-setup.exe` 与
   `Knote_0.1.0_x64_en-US.msi`。
2. `deleteAppDataOnUninstall: true`（Electron）vs Tauri 默认**保留用户数据**。
   笔记类应用卸载即删全部源文件风险很高，故未加自定义 NSIS hook 去对齐。
3. NSIS 安装模式：Electron `perMachine: false` + 允许改目录；Tauri 默认
   `installMode: currentUser`（`RequestExecutionLevel user`，装到 `%LOCALAPPDATA%\Knote`）。
4. `allowDowngrades` 为 Tauri 默认 `true`：静默模式下用高版本覆盖低版本不被拒绝。
   本工程的数据只读守卫按 `manifest.formatVersion > 2` 判定，与 app 版本号解耦，
   因此降级不会绕过数据安全底线；如需禁止降级，在
   `bundle.windows.allowDowngrades` 设 `false` 后重新出包。

发布前检查清单：

1. **版本号三处同步**：`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`（version）、`package.json`
2. **用户可见名称一律为产品名 `Knote`**：窗口标题（config `app.windows[].title`）、
   安装包与开始菜单名（`productName`）、主程序名（Cargo `[[bin]] name`）、关于页文案。
   **禁止出现工程内部代号**；内部代号只允许留在代码目录名、crate 名、npm 包名与
   开发者文档里
3. **图标**：确认 `src-tauri/icons/` 为最新（源：`megalith/resources/icon.svg`）
4. **Release Profile**：`Cargo.toml` 已配 `strip + lto + codegen-units=1`（体积优先；release 全量编译比 debug 慢得多，属正常）
5. `bundle.identifier`（`com.knote.linrust`）不要随意改——它决定数据目录与升级识别；
   这是唯一刻意保留内部代号的标识，属实现细节，不出现在 UI
6. **如实标注验收边界**：xr00–xr05 已完成，61 个接口无占位实现，Windows 安装包
   安装 / 启动 / 升级识别 / 卸载均已实机验证；但**未接真实模型服务商与真实 API Key**、
   **未产出 macOS / Linux 包**（需各自平台或 CI）。两处有意实现差异（时区名、
   HTML 正文提取器）见本页「当前状态」，安装策略差异见上文「xr05 验收记录」

**跨平台发布的约束**：Tauri 无法在
Windows 上交叉编译 macOS / Linux 包（需 Xcode / gcc 各自工具链）。Windows 安装包本机产出；
macOS / Linux 包走 CI（GitHub Actions 三平台 runner）是标准做法，本地不折腾。

## 架构要点

- **契约不变**：`IpcResult<T>` JSON 形状与错误码前缀沿用 Electron 期契约——前端零改动是迁移目标。
  Rust `SystemState` 用 `#[serde(rename_all = "camelCase")]` 输出 `dataDir` / `dbOpen` /
  `appVersion`，否则 `App.tsx` 的 `dbOpen` 判空会误弹目录门。
- **存储**：本地文件是源，`.index/index.db` 是派生索引，与
  [存储架构](../rdoc/architecture/存储架构.md)一致。源目录布局沿用 Electron 期形态：
  `notes/<id>.md`、`essays/<id>.md`、
  `conversations/<id>.json`、`schedule.json`、`profile.json`、`models.json`、
  `web.json`、`search-dict.json`、`trash/`、`attachments/<sha256前16位>`；
  JSON 为 2 空格缩进 + 尾换行，写入一律 tmp→sync→rename。
- **索引重建**：`idx_meta` 记录 `indexSchema` / `sourceCount` / `searchDict` 指纹，
  任一不符即全量重建（坏文件跳过并记 warn），源数据无损。
- **分词**：索引端 `cut_for_search`、查询端 `cut`（均为 jieba）；自定义词表注入 jieba
  用户词典并触发索引重建。
- **强制点**：写操作先过 `assert_writable()`（`manifest.formatVersion > 2` → 只读），
  再检查锁定；删除一律软删除进 `trash/`，恢复保留原 id 与锁状态、拒绝覆盖。
- **AI / 联网语义沿用 Electron 期实现**：SSE 按字节增量切行
  （中文多字节跨 chunk 不断裂）、两协议归一为 `LlmEvent`、工具参数分片累积；
  联网工具只在 `webEnabled()` 为真时注入模型工具表，且 system prompt 的能力边界段
  与工具表同源，避免「工具能调但 prompt 说不能」。
- **状态机隔离**：只有 `MODEL_REQUEST_FAILED` / `MODEL_TIMEOUT` → offline，
  401/404 → misconfigured，429/5xx → limited；`MODEL_BAD_RESPONSE` 与所有 `WEB_*`
  不改 AI 可用性，联网失败不该让本地记事能力一起显示离线。
- **无端口**：所有前后端通信走 Tauri IPC（进程内），模型与联网请求由 Rust 侧
  `reqwest` 发出、不经 WebView，CSP 无需为外部域名开口子；dev 期的 1420 只服务 HMR。

## 相关文档

| 文档 | 内容 |
|---|---|
| [rdoc/architecture/架构总览.md](../rdoc/architecture/架构总览.md) | **当前架构**：模块地图、IPC 契约、检索与发布要点 |
| [rdoc/architecture/存储架构.md](../rdoc/architecture/存储架构.md) | 「文件是源、索引是派生」的存储模型（实现映射已对齐 src-tauri） |
| [rdoc/architecture/技术架构.md](../rdoc/architecture/技术架构.md) | 技术选型与硬约束（依赖纪律、编辑器选型、SSRF 防线） |
| ../changelogs/ | 功能变更蒸馏记录（xp/xr 批次脉络） |
| ../demo/ | 早期可视化原型（设计溯源，不再是界面基准） |
