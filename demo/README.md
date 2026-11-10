# demo — Knote 高保真交互原型

> **定位**：这是一份**交互稿**，不是产品的简化版，也不是界面的实现基准。
> 它的唯一职责是在**人（用户 / 工程师）与 AI 之间架一座可视化的桥**——
> 把「说一句话会发生什么」变成可以直接点、可以直接指着说「这里不对」的东西。
>
> **界面实现基准是 [`../linrust/src/`](../linrust/src/)**，不是本目录。
> 改 demo 不会改产品；改产品界面请改 linrust。

## 打开方式

双击 `index.html` 即可。**无构建、无依赖、无 Node、无网络**。

首次打开会弹「设置数据保存目录」——点一下按钮即可（原型没有真实目录对话框）。
数据存 `localStorage`（键 `knote.v2`）；想恢复初始种子数据，在 DevTools 里删掉这个键刷新。

## 保真边界（最重要的一节）

原则是 **交互保真、内核占位**：交互流程必须真跑，因为流程没法从静态图里评估；
重型内核用占位块，因为它验证的是「效果」而非「界面结构」。

### ✅ 保真：可据以评审与点验

布局与尺寸、**16 类页签**（`home` `schedule` `notes` `essays` `search` `webresult` `noteedit`
`essayedit` `noteread` `essayread` `settings` `personal` `prefs` `models` `about` `trash`，
与产品 `TabKind` 集合逐项一致；产品是 15 个面板文件，因 `ReadPanel.tsx` 一个文件服务
`noteread`+`essayread` 两种 kind）、首页常驻不可关闭、按「类型+对象 id」复用、脏标记圆点与关闭前确认、
首页仪表盘全部板块（月历状态点 / 过期警示 / 选中日议程 / 最近对话 / 10 个入口 / 概览 / 示例指令）、
日程详情抽屉与编辑抽屉、三类对象的锁定与解锁二次确认、回收站软删除→恢复→彻底删除→清空、
列表/卡片视图切换、搜索的显式触发与分页与分类计数、离线与只读横幅、头像裁剪（真实 canvas 导出）、
模型协议/vision/测试连接、流式打字机与停止与思考流折叠、历史对话改名/删除/锁定。

> **原型先行项（产品尚未跟进）**：`dict`（搜索词表）、`web`（联网能力）已独立成第 17、18 类页签。
> 产品目前仍把二者放在系统设置面板内，`TabKind` 里没有 `dict` / `web`。
> 这是刻意让原型先走一步——先在原型里看效果、确认值得，再决定是否改产品的
> `TabKind` / `WorkPane` / `TabBar` / 四语词典（改动面见 `js/render.js` 的路由注释）。
> 组织方式仿微软设置：子页有面包屑可返回系统设置，设置页只留状态摘要与「去管理」入口。

关键尺寸实测对齐产品：抽屉 **420px**、月历格 **34px**、编辑器双栏 **1:1（实测 500/500）**、随笔正文不限宽不居中。

### 🟡 占位：只评审外壳，不评审内核效果

| 产品实现 | 原型呈现 | 为什么不能保真 |
|---|---|---|
| Tiptap 富文本（随笔 WYSIWYG） | 占位块 + 可编辑的 Markdown 源码框 | Tiptap 只发 ESM/CJS 且含裸模块名，无 UMD；`file://` 下 ESM 被 CORS 拦死，引入即需构建步骤 |
| Markdown 预览（记事右栏） | 占位块（左栏源码仍可编辑） | 同上（`@tiptap/markdown` + `marked`） |
| mermaid 图表 | 不渲染，代码块以文本呈现 | 官方 UMD 构建 5.5MB，与零依赖定位冲突 |
| 四语词典（4 × 667 行） | 语言下拉可切，界面文案仍是中文；仅**日期格式化**真正跟随 locale | 移植 2,671 行词典会让原型体量翻倍，而它验证的是 i18n 内容而非界面结构 |
| FTS5 trigram + bm25 + 语义扩展 | 本地子串匹配 | 浏览器无 SQLite。检索**交互**保真，**召回质量**不保真 |
| 真实模型流式对话 | 本地正则引擎驱动的假打字机 | 原型无网络与 Key。见下方「诚实条款」 |
| 联网检索 | 构造与产品 `WebResult` 同形的假数据 | 同上；结果页签的整理稿/角标/来源列表/存为记事随笔 等交互保真 |
| 文件化存储、原子写、迁移 | `localStorage` | 浏览器无文件系统，**结构性不可原型化** |

占位块刻意**写明技术名与它在产品中的职责**（如「此处使用 Markdown 预览（Tiptap 只读实例 + mermaid 渲染）」）。
这不是偷懒，而是把技术约束摆到台面上——它正是人和 AI 该协商的地方。

### ⚠️ 诚实条款

1. **意图引擎与产品是两套东西**。产品用真实大模型 function calling，且**已明确移除本地正则引擎**
   （见需求文档 §4.4 变更说明）。本目录的 `js/intent.js` 是正则替身，只为驱动界面交互，
   **不代表产品行为**。别拿它的识别能力去推断产品的识别能力。
2. **FR-53~58（存储形态与生命周期）与 §5 错误码体系只能在产品中验收**，原型不作为依据。
3. 原型刻意保留产品的两条硬约束，因为它们本身就是交互：未配置模型时**如实报错、不假装听懂**；
   解锁与回收站操作**拒绝执行并指路界面**（FR-60f / FR-62j）。

## 文件结构

```
demo/
├── index.html          # 单页外壳：两栏布局 + 4 个弹窗 + 2 个抽屉；尾部按依赖顺序加载 js
├── css/style.css       # 全部样式。后半段「对齐产品新增」的类，尺寸取自产品 styles.css 实测值
├── image/icon.svg
└── js/
    ├── datetime.js     # 日期工具，对齐 linrust/src/shared/datetime.ts（纯 Date/Intl，无依赖）
    ├── icons.js        # 68 个内联 SVG 图标，路径数据取自 lucide-solid（ISC），与产品图标同源
    ├── state.js        # 数据模型 + 页签/锁定/回收站的纯逻辑。数据形状对齐 preload/types.ts
    ├── theme.js        # Seed → CSS 变量派生的主题系统（四预设 + 自定义）
    ├── intent.js       # 意图解析**替身**（见上方诚实条款）
    ├── render.js       # 对话流式渲染 / 页签栏 / 路由（18 个 kind）/ 横幅 / 抽屉
    ├── panels.js       # 18 个面板的 HTML 构造 + 占位块
    └── ui.js           # 全部事件绑定与交互流程
```

加载顺序有依赖，改 `index.html` 尾部的 `<script>` 顺序会直接报错。

## demo ↔ 产品 对照

| demo | linrust |
|---|---|
| `js/state.js` | `src/store.ts` + `src/preload/types.ts` |
| `js/render.js` | `src/components/{MessageList,TabBar}.tsx` + `App.tsx` |
| `js/panels.js` | `src/components/panels/*.tsx`（产品 15 个文件 / 16 类 kind；原型另有 `dict`、`web`） |
| `js/ui.js` | 各组件的 `onClick` + `src/ipc.ts` 的调用侧 |
| `js/theme.js` | `src/theme.ts` |
| `js/datetime.js` | `src/shared/datetime.ts` |
| `js/icons.js` | `lucide-solid`（渲染层） |
| `css/style.css` | `src/styles.css` |

## 怎么用它协作

- **对用户 / 产品**：直接在浏览器里点。想改什么就指着屏幕说，比文字描述准确得多。
- **对工程师**：评审**交互流程与布局尺寸**。要抄样式请抄 `css/style.css` 后半段
  （已对齐产品实测值），但**别抄 `js/` 的实现**——它是 `innerHTML` 字符串拼接，产品是 SolidJS 细粒度响应式。
- **对 AI**：这是理解产品交互意图最快的入口（4,704 行、零构建、可整体读入）。
  但**改代码要去 linrust**；把 demo 的实现当成产品实现是常见误解。

## 维护约定

- 需求文档 [`rdoc/requirements/主界面需求文档.md`](../rdoc/requirements/主界面需求文档.md) 是权威。
  原型与文档不一致时，**以文档为准并回改原型**（文档 §8）。
- 保真边界表（文档 §8.1）与本 README 需同步维护。新增重型依赖时先判断它落在哪一侧。
- 界面文案禁止出现「这是演示 / 样例」之类旁白（NFR-03）——原型要按真实产品的口吻工作，
  占位块是唯一例外，且它是给人看的说明而非界面文案。

## 相关文档

| 文档 | 内容 |
|---|---|
| [rdoc/requirements/主界面需求文档.md](../rdoc/requirements/主界面需求文档.md) | 权威需求；§8 原型对照、§8.1 保真边界、§8.2 验收口径 |
| [rdoc/architecture/技术架构.md](../rdoc/architecture/技术架构.md) | 当前技术选型与硬约束（选型演变脉络见 changelogs/） |
| [rdoc/architecture/存储架构.md](../rdoc/architecture/存储架构.md) | 「文件是源、索引是派生」——原型无法表达的部分 |
| [../linrust/](../linrust/) | Tauri 2 + Rust 主实现：**界面与 IPC 契约的基准** |
