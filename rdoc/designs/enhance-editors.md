# 编辑器升级设计（日程抽屉 · 记事 Markdown · 随笔富文本）

| 项 | 内容 |
|---|---|
| 位置 | `rdoc/designs/enhance-editors.md` |
| 版本 | v1.0（已实施；E01–E06 代码完成，typecheck / build / i18n 603 键对称，全通过；R2 无损往返闸已用 Node 实测通过） |
| 状态 | 代码完成。**mermaid 在现有 CSP 下渲染已应用内实测通过**（2026-11-03，dev 模式）：flowchart 在 `script-src 'self'`（无 `'unsafe-eval'`）下正常出图，R1（CSP 冲突）销账，§5.5 无需改 CSP。**仍待实测**：打包产物 `file://` 下惰性 chunk 加载（需 `npm run package:win` 后启动安装包，写一个 ```mermaid 块验证）。spike 面板已清理完毕（依赖与 CSP 实测结论见 §5.5 与技术架构）。**补充（2026-11-03）**：mermaid 代码块在**只读态**（记事预览栏 / 阅读页签）隐藏源码、只显示图表（`.chart-only.has-chart`，见 `MermaidCodeBlock.ts` 的 `syncVisibility`）；可编辑态（随笔 WYSIWYG）源码与图并存；渲染失败时保留源码以便对照修改 |
| 依据 | [主界面需求文档](../requirements/主界面需求文档.md) FR-14 / FR-16 / FR-17 / FR-37 / FR-51 / FR-53 / FR-63b、[技术架构](../architecture/技术架构.md)「第三方依赖的破例记录」与「编辑器选型（xp07）」、[存储架构](../architecture/存储架构.md)、[i18n 方案](i18n-方案.md) |
| 批次 | **xp07**（E00–E06，见 §11）。**注意批次号**：联网检索（W 系列）占用 xp06，本编辑器批次因编号冲突整体改为 xp07 |
| 日期 | 2026-11-02 |

> **一句话摘要**：把三类对象「挤在一个 480px 弹窗里」的编辑方式拆开——日程改右侧抽屉（字段少、要频繁开合），记事改 Markdown 源码页签（左源码右预览），随笔改 Tiptap 富文本页签（所见即所得）。三者都建在 **Tiptap** 之上；正文一律以 **Markdown** 落盘（不存 HTML），因此存储格式、FTS 索引 schema、AI 工具口径**全部不变**。

---

## 1. 为什么做

现状是 `ItemEditModal.tsx`（178 行）一个弹窗服务三类对象，`.modal` 宽 480px、`max-height: 82vh`，正文是一个 `rows={8}` 的原生 `<textarea>`。这个尺寸对「改一个日程时间」刚好，对「写一篇两千字带代码块和图表的记事」是灾难：

- **操作面积不足**。正文只有 8 行可见，长文编辑要反复滚动，无法对照上下文。
- **无格式能力**。记事与随笔的源文件本来就是 `.md`（FR-53），但界面把 Markdown 当纯文本处理：列表卡片直接 `{n.content}` 输出，编辑框是裸 textarea，用户写的 `# 标题`、表格、代码块在软件内**永远看不到渲染结果**。存储格式承诺了 Markdown，界面没有兑现。
- **三类对象的编辑节奏被强行统一**。日程是高频、短平快的字段修正（改时间、勾完成），适合不打断上下文的侧滑；记事/随笔是低频、长时、沉浸式的写作，适合占满右栏的独立页签。用一个弹窗同时服务两种节奏，两边都不讨好。
- **弹窗是模态的，写作不该是模态的**。写随笔时想回头翻一眼日程、对照一条搜索结果，现在必须先关掉弹窗（丢上下文）。页签是并列的，可以同时开着。

需求文档 FR-51 当前写的是「编辑对象**以弹窗进行**」——这条要被本设计推翻并改写（§14）。

## 2. 目标与非目标

**目标**

- **日程 → 右侧抽屉**：滑入滑出，不遮全屏，Esc / 点遮罩 / × 关闭；字段与今日程弹窗一致（标题、日期、时间、备注），备注文本域显著加高。
- **记事 → Markdown 编辑页签**：左源码右预览的分栏编辑器，预览由 Tiptap 渲染，**支持 mermaid 代码块**（流程图 / 时序图 / 甘特图 / 类图 / 饼图等）。
- **随笔 → 富文本编辑页签**：Tiptap 所见即所得 + 工具栏（加粗、斜体、标题、列表、任务列表、引用、代码块、表格、链接、分隔线）。
- **三者共用一套 Tiptap 内核与扩展装配**，差异只在「输入方式」（源码 textarea vs contenteditable）。
- **正文格式对存储透明**：`.md` 文件里存的仍是人类可读的 Markdown（FR-53 承诺不破），FTS 索引口径不变，AI 的 `add_note` / `add_essay` / `update_*` 工具语义不变。
- **页签体系支持「同类型多开」**：记事 A 与记事 B 可以同时开着编辑（现 `openTab` 按 kind 去重，必须扩展）。
- **未保存保护**：脏页签带标记，关闭前二次确认；Ctrl+S 保存。

**非目标**

- **不存 HTML / ProseMirror JSON**。理由见 §6.1（污染 trigram 索引、破坏 FR-53 可读性、AI 与人工编辑口径分裂）。
- **不做自动保存、不做版本历史、不做冲突合并 UI**。保存是显式动作（Ctrl+S 或点按钮）。
- **不做图片上传 / 附件插入到正文**。`Image` 扩展只支持粘贴外链 URL；本地图片插入涉及附件生命周期与 md 内引用格式，另立设计。
- **不做协同编辑、不做多光标、不做插件市场**。
- **不给日程做页签**。日程字段就四个，页签是浪费；抽屉正好。
- **不改搜索摘要的 Markdown 噪声**。搜索结果 `snippet()` 会带 `**` / `#` 等字符（§6.2 说明了为什么不值得动索引）。
- **不做数学公式（KaTeX / MathJax）**。mermaid 已经是一个重量级依赖，公式渲染另议。
- **不动 `ItemEditModal` 之外的模型弹窗、联网能力弹窗**。那两个是配置表单，弹窗尺寸合适。

## 3. 现状与约束（动手前必须读懂的六条）

1. **技术栈是 Electron + SolidJS，没有路由库**。页签是自研的：`store.ts` 的 `tabs()` signal + `WorkPane.tsx` 的 `<Switch>/<Match>` 手动分发。新增页签类型 = 改 4 处（`TabKind` 枚举、`Tab` 结构、`WorkPane` 的 Match、`icon.tsx` 的 `TAB_ICONS`——后者是 `Record<TabKind, ...>`，漏一项 typecheck 直接报错）。

2. **`openTab` 目前按 kind + query 去重**（`store.ts` L159）：
   ```ts
   let tab = list.find((t) => t.kind === kind && (t.query == null ? q == null : t.query === q))
   ```
   这条规则对「记事列表页签」正确，对「记事编辑页签」错误——编辑 A 和编辑 B 必须能并存。需要按 `kind + itemId` 去重（§7.4）。

3. **存储：源文件是唯一真相，索引是派生物**（FR-54）。`notes/<id>.md` 与 `essays/<id>.md` 都是 Markdown + YAML front matter，编解码在 `src/main/store/files.ts` 的 `encodeMd` / `decodeMd`。**front matter 之后的一切原样保留、不 trim**——这意味着正文格式完全由渲染层决定，主进程不参与。

4. **FTS 索引存的是「标题 + 完整原始正文」**（`indexdb.ts` L341 / L362 的 `docsUpsert`），tokenizer 是 `trigram`。若正文变成 HTML，`<div class="...">`、`&nbsp;`、`</p>` 会全部进索引：搜 `div` / `class` 会误命中，`snippet(docs_fts, 1, ...)` 产出的摘要会带标签噪声（`repos.ts` L707）。这是「不存 HTML」的硬性理由之一。

5. **第三方依赖的破例硬约束**（[技术架构](../architecture/技术架构.md) L101）：只允许**纯 JS、无 native 编译产物**的库，否则会破坏「单台 Windows 机器一键产出三平台安装包」这一立项硬需求。Tiptap（ProseMirror 系）与 mermaid 都是纯 JS，满足约束；但**体积与 CSP 是新风险**，必须先做 spike（§5.5）。

6. **CSP 已经写死在 `src/renderer/index.html` L6**：
   ```html
   <meta http-equiv="Content-Security-Policy"
         content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:;" />
   ```
   没有 `'unsafe-eval'`，也没有 `worker-src` / `frame-src`。mermaid 依赖链里有 katex、cytoscape、chevrotain、stylis，**是否有任一处走 `eval` / `new Function` / WASM 必须实测**，不能靠读文档猜。`style-src 'unsafe-inline'` 已放开，mermaid 注入 SVG 内联样式没问题。

**触发点清单（改造时必须全部覆盖，共 6 处）**

| # | 位置 | 当前调用 | 改为 |
|---|---|---|---|
| 1 | `panels/SchedulePanel.tsx` L68 | `openNewItem('schedule')` | `openScheduleDrawer(null)` |
| 2 | `panels/SchedulePanel.tsx` L125 | `openEditItem('schedule', s.id)` | `openScheduleDrawer(s.id)` |
| 3 | `panels/HomePanel.tsx` L320 | `openEditItem('schedule', s.id)` | `openScheduleDrawer(s.id)` |
| 4 | `panels/NotesPanel.tsx` L36 / L74 | `openNewItem('notes')` / `openEditItem('notes', n.id)` | `openNoteEditor(null)` / `openNoteEditor(n.id)` |
| 5 | `panels/EssaysPanel.tsx` L35 / L72 | `openNewItem('essays')` / `openEditItem('essays', e.id)` | `openEssayEditor(null)` / `openEssayEditor(e.id)` |
| 6 | `panels/WebResultPanel.tsx` L43-50 | `openNewItem(kind, { title, body })` | `openNoteEditor(null, draft)` / `openEssayEditor(null, draft)` |

另有 2 处状态清理点：`App.tsx` L86-89（挂载点）与 `store.ts` L252（`deleteAllUserData` 里的 `setEditingItem(null)`）。

## 4. 三者的编辑形态差异（先定形态，再选库）

| | 日程 | 记事 | 随笔 |
|---|---|---|---|
| 载体 | **右侧抽屉**（420px，遮罩不模糊全屏） | **独立页签**（占满右栏） | **独立页签**（占满右栏） |
| 输入方式 | 原生表单控件 | **Markdown 源码 textarea** | **Tiptap 所见即所得** |
| 是否有预览 | — | 有（右栏 Tiptap 只读实例，含 mermaid） | 无（编辑器本身即预览） |
| 落盘格式 | `schedule.json` 字段 | **Markdown 原文，逐字节保真** | **Markdown（Tiptap `getMarkdown()` 序列化）** |
| 往返损耗风险 | 无 | **零**（不经解析器） | 有（§6.3 有验收闸） |
| 典型时长 | 5 秒 | 数分钟 | 数十分钟 |
| 同时打开多个 | 不需要（抽屉一次一个） | 需要 | 需要 |

**为什么记事用「源码 + 预览」而不是也用 Tiptap WYSIWYG？**

三个理由，第一个是决定性的：

1. **零往返损耗**。源码 textarea 的内容**原样**写进 `.md`，不经过任何解析/序列化。用户手写 mermaid、脚注、HTML 块、定义列表、嵌套引用，全部保真。而 WYSIWYG 路径必须 md → ProseMirror doc → md 往返，**任何未注册扩展能表达的构造都会被静默丢弃**（Tiptap 官方文档原话：*"Unsupported constructs will be dropped/stripped from the resulting editor document"*）。记事是「什么都往里塞」的容器，最不能承受这种损耗。
2. **符合用户分工意图**。用户明确要「三个用不同的」。若记事和随笔都是 Tiptap WYSIWYG，两者只是工具栏配置差异，等于没分。记事面向熟悉 Markdown 的人（要写代码块、画图表），随笔面向只想写字排版的人。
3. **mermaid 编辑体验更好**。图表源码需要反复调语法看结果，分栏实时预览比 NodeView 内联渲染更适合调试。

**随笔为什么可以接受往返损耗？** 因为从本版起随笔的「源」就是编辑器本身，不是人手写的 markdown。唯一的损耗路径是「用户/AI 用编辑器不支持的语法写进 `.md` → 在软件里打开 → 保存」，这条路径由 §6.3 的验收闸与 §12 的挂账覆盖。

## 5. 选型决策

### 5.1 编辑器内核：Tiptap v3（用户指定）

| 方案 | 依赖性质 | Markdown | mermaid | SolidJS | 采用 |
|---|---|---|---|---|---|
| **Tiptap v3**（`@tiptap/core` + ProseMirror） | 纯 JS ✓ | 官方 `@tiptap/markdown` | 需自写 NodeView（工作量小） | 无官方绑定，**手写适配层**（§5.2） | **采用** |
| Vditor | 纯 JS，但 **npm 包 23.6MB / 653 文件**，且 lute 渲染引擎默认从 CDN 拉取资源（离线 Electron 需自建 cdn 目录并改 `options.cdn`） | 内置 | 内置 ✓ | 支持原生 JS | 否 |
| Toast UI Editor | 纯 JS，体积中等 | 内置 | 需插件 | 无绑定 | 否 |
| CodeMirror 6 + markdown-it + mermaid | 纯 JS，最轻 | 需自己接 | 需自己接 decoration | 无绑定 | 否（拼装成本高于 Tiptap，且随笔仍要另找一个富文本内核 = 两套编辑器） |
| Monaco Editor | 有 worker + 体积巨大 | — | — | — | 否（明确排除） |

**决定采用 Tiptap 的核心理由**：记事与随笔**共用一套渲染管线**。记事的预览面板就是一个 `editable: false` 的 Tiptap 实例，与随笔的编辑器用完全相同的扩展集——用户在记事里看到的 mermaid 渲染效果，与随笔里的一致，样式只维护一份。选 Vditor 会引入第二套渲染引擎（lute）、第二套主题体系、第二套 mermaid 实现，与 Tiptap 无法共享任何代码。

Vditor 的「内置 mermaid」看似省事，但代价是：23.6MB 的包、CDN 资源本地化的额外工程、以及和 Tiptap 并存导致的两套编辑器。**用户指定 Tiptap 后，这个权衡不再存在**——mermaid 自写一个 CodeBlock NodeView 即可（§5.4，约 120 行）。

### 5.2 SolidJS 集成：手写适配层，不用第三方 binding

npm 上的 Solid 绑定（`tiptap-solid`、`@andesine/tiptap-solid`、`@vrite/tiptap-solid`）**全部是 Tiptap v2 时代的产物，最近更新在 2–5 年前**，与 v3 不兼容。且 Tiptap 官方只维护 React / Vue 绑定。

**决定：自己写一个约 60 行的 `useTiptap()`**。理由：Tiptap v3 的 `Editor` 类本身就接受 `element` 选项并自行管理挂载/卸载，比 React 的 `useEditor` 更简单——不需要任何框架适配魔法：

```ts
// src/renderer/editor/useTiptap.ts
import { onMount, onCleanup, createSignal, type Accessor } from 'solid-js'
import { Editor, type EditorOptions } from '@tiptap/core'

/**
 * Tiptap v3 的 Solid 适配层。
 * Editor 自己管理 element 挂载，这里只负责生命周期与「事务 → signal」的桥接。
 * 不用第三方 binding：npm 上的 solid 绑定全是 v2 时代产物，与 v3 不兼容。
 */
export function useTiptap(options: Omit<EditorOptions, 'element'>): {
  ref: (el: HTMLDivElement) => void
  editor: Accessor<Editor | null>
  /** 工具栏需要响应式读取 isActive/can；每次 transaction 自增以触发重算 */
  rev: Accessor<number>
} {
  let inst: Editor | null = null
  let host: HTMLDivElement | null = null
  const [editor, setEditor] = createSignal<Editor | null>(null)
  const [rev, setRev] = createSignal(0)

  const ref = (el: HTMLDivElement): void => { host = el }

  onMount(() => {
    if (!host) return
    inst = new Editor({ ...options, element: host })
    // 工具栏按钮的 active/disabled 态不在 signal 里，靠事务计数驱动重算
    inst.on('transaction', () => setRev((n) => n + 1))
    setEditor(inst)
  })
  onCleanup(() => { inst?.destroy(); inst = null; setEditor(null) })

  return { ref, editor, rev }
}
```

要点：
- **不双向绑定 signal 与文档内容**。ProseMirror 自己持有文档状态，硬同步会造成光标跳动与循环更新。只在保存时读 `editor.getMarkdown()`。
- `rev` 信号是给工具栏用的：`editor.isActive('bold')` 不是响应式的，必须靠 transaction 计数触发 Solid 重算。
- `onCleanup` 里 `destroy()` 是必须的——页签关闭会卸载组件，ProseMirror 的 view 与 DOM observer 不销毁会泄漏。

### 5.3 Markdown 双向转换：`@tiptap/markdown`（官方，Beta）

| 包 | 版本 | 底层 | peer | 采用 |
|---|---|---|---|---|
| **`@tiptap/markdown`**（官方） | 3.32.1（文档标 **Beta**） | `marked ^17` | `@tiptap/core@3.32.1`、`@tiptap/pm@3.32.1`（**精确版本**） | **采用** |
| `tiptap-markdown`（社区，aguingand） | 0.9.0 | `markdown-it ^14` + `prosemirror-markdown` | `@tiptap/core ^3.0.1`（宽松） | 备选（官方 Beta 出问题时降级到此） |

**API 契约**（已从官方文档核实）：

```ts
// 序列化：文档 → Markdown
const md = editor.getMarkdown()

// 解析：Markdown → 文档（初始内容）
new Editor({ extensions: [Markdown, StarterKit, ...], content: md, contentType: 'markdown' })

// 解析：Markdown → 文档（运行时替换全部内容）
editor.commands.setContent(md, { contentType: 'markdown' })

// 直接用底层管理器（记事预览面板可用它拿 JSON）
editor.markdown.parse(md)      // → ProseMirror JSON
editor.markdown.serialize(json) // → Markdown
```

官方文档的三条**必须遵守的告诫**：
1. **Always use `contentType: 'markdown'`**——不传就当 HTML 解析，结果完全不同。
2. **Supported constructs are preserved only if a matching extension is registered**（表格要 `TableKit`，图片要 `Image`）。没注册的构造在往返中**静默消失**。
3. **Test round-trip conversion**——这正是 §6.3 验收闸的由来。

**版本钉死**：`@tiptap/markdown` 的 peerDependencies 是**精确版本号**（`3.32.1`，不是 `^3.32.1`）。因此 `package.json` 里 `@tiptap/core` / `@tiptap/pm` / `@tiptap/starter-kit` / 各 extension 必须**全部钉在同一个 3.32.x**，升级时整组一起升，否则 npm 会报 peer 冲突或（更糟）静默装出不匹配的组合。

**扩展装配**（记事预览与随笔编辑器**共用同一份**，见 `src/renderer/editor/extensions.ts`）：

```ts
import StarterKit from '@tiptap/starter-kit'   // v3 已含 Link / Underline / CodeBlock / HardBreak 等
import { Markdown } from '@tiptap/markdown'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import Highlight from '@tiptap/extension-highlight'
import { MermaidCodeBlock } from './MermaidCodeBlock'

export function buildExtensions() {
  return [
    Markdown,
    StarterKit.configure({ codeBlock: false }),  // 让位给 MermaidCodeBlock
    MermaidCodeBlock,
    TableKit.configure({ table: { cellMinWidth: 120 } }),
    Image,
    TaskList,
    TaskItem.configure({ nested: true }),
    Highlight
  ]
}
```

> **实施时需核实**：v3 `StarterKit` 的确切包含项（Link / Underline 是否内置）、`TableKit` 的导出名。若 `StarterKit` 不含 `Link`，需显式加 `@tiptap/extension-link`（并配置 `openOnClick: false` + 走 `webOpenExternal` IPC，**绝不在 Electron 内直接打开链接**，见 §7.7）。

### 5.4 mermaid：CodeBlock 的 NodeView，不做自定义节点

两种实现路径：

| | A. 自定义 `mermaidBlock` 节点 | **B. 扩展 `CodeBlock` 加 NodeView**（采用） |
|---|---|---|
| Markdown 往返 | 需自己写 `parseMarkdown` / `renderMarkdown` / `markdownTokenizer`，把 info string 为 `mermaid` 的 fence 路由进来 | **天然精确**——StarterKit 的 CodeBlock 已实现 ```` ```lang ```` fence 的双向转换，语言名存在 `attrs.language` 里 |
| 源码可见/可编辑 | 需自己在 NodeView 里做编辑器 | ProseMirror 原生处理（`<pre><code>` 是 contenteditable 的） |
| 实现风险 | 高（Beta 包的 tokenizer 扩展点文档不全） | 低 |
| 代码量 | ~200 行 | ~120 行 |

**采用 B**。核心结构：

```ts
// src/renderer/editor/MermaidCodeBlock.ts
import CodeBlock from '@tiptap/extension-code-block'
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/core'  // v3 提供框架无关的 DOM NodeView

/**
 * 语言标记为 mermaid 的代码块：在源码下方实时渲染图表。
 * 不改 Markdown 往返——fence 与 language attr 由 CodeBlock 原样序列化，
 * 用户手写/粘贴的 ```mermaid 块零损耗落盘。
 */
export const MermaidCodeBlock = CodeBlock.extend({
  addNodeView() {
    return ({ node, editor, getPos }: NodeViewProps) => {
      // 非 mermaid 语言：返回 false 交回默认渲染，避免给所有代码块套一层壳
      if (node.attrs.language !== 'mermaid') return false as unknown as HTMLElement
      // ... 构造 wrapper：上半是 ProseMirror 接管的 <pre><code contenteditable>，
      //     下半是图表容器 + 错误态；源码变更后 debounce 400ms 重渲染
    }
  }
})
```

**渲染细节**
- **惰性单例**：`const mermaid = (await import('mermaid')).default`，模块级缓存 Promise，首次遇到 mermaid 块才加载（§5.5 的 chunk 拆分依赖这一点）。
- **debounce 400ms**：源码逐字符输入时不重渲染；停止输入 400ms 后渲染。渲染期间显示上一次成功的图（不清空），失败则在图区域显示错误文案 + 保留旧图。
- **语法错误不炸编辑器**：`mermaid.parse(src, { suppressErrors: true })` 先校验，失败就把错误信息渲染成红色文本块（i18n 键 `editor.mermaid.err`），**绝不 throw**。用户正在改语法时看到报错是正常反馈。
- **`securityLevel: 'strict'`（强制）**：mermaid 内置 DOMPurify，strict 模式下标签内的 HTML 被转义、`click` 交互指令被禁用。正文是用户数据，且 AI 也会写入随笔正文——这是间接 prompt 注入的一条潜在路径（模型被诱导写一个带 `click` 指令的图表，点击后执行 JS）。strict 从结构上堵死。
- **唯一 id 前缀**：`mermaid.render(id, src)` 的 id 必须全局唯一且不含特殊字符，用 `knote-mm-${seq++}`。同一文档内多个图表、以及记事预览与随笔编辑器并存时都会撞 id。
- **主题跟随**（NFR-05）：mermaid 不认 CSS 变量。渲染前从 `getComputedStyle(document.documentElement)` 读 `--bg-elev` / `--text` / `--accent` / `--border`，映射到 `themeVariables`；明暗由 `theme.ts` 已有的 `lum(bg)` 判定选 `'dark'` / `'default'`。主题切换时（`profile().theme` 变化）对已渲染的图表触发一次重渲染。

### 5.5 依赖体积与 CSP：**E00 spike 闸**（开工前必做）

这是本设计**唯一可能推翻方案的地方**，因此排在最前，且必须先于任何 UI 代码。

**风险 1：CSP 冲突**。mermaid 12 的依赖链是 `d3 / cytoscape / cytoscape-fcose / katex / chevrotain / stylis / roughjs / dagre-d3-es / elkjs / dompurify / @iconify/utils`。其中任一使用 `eval` / `new Function` / WASM，都会被现有 `script-src 'self'` 拦下。

**风险 2：体积**。`mermaid@12.2.0` 的 npm `unpackedSize` 是 122MB（含 docs/dev 产物），实际 `dist` 需实测。Tiptap + ProseMirror 全套约 1MB min。asar 增量若超过 **8MB** 需要重新权衡。

**风险 3：动态 chunk 在打包后的 `file://` 下能否加载**。开发期 renderer 由 `ELECTRON_RENDERER_URL` 提供（http），生产期是 `win.loadFile(out/renderer/index.html)`（`file://`）。`import('mermaid')` 会产出独立 chunk，其在 `file://` + CSP `'self'`（opaque origin）下的加载行为**必须实测**。

**spike 内容**（一个可丢弃的临时页签面板，约 100 行，不进主干）：
1. `npm i @tiptap/core@3.32.1 @tiptap/pm@3.32.1 @tiptap/starter-kit@3.32.1 @tiptap/markdown@3.32.1 mermaid`
2. 挂一个最小编辑器 + 一个硬编码的 ```` ```mermaid ```` flowchart，验证渲染出 SVG。
3. `npm run build` 后启动打包产物（或至少 `electron-vite build` + 用 `loadFile` 跑一次），验证**生产模式**下 chunk 加载与 CSP 都通过。
4. 记录 `out/renderer` 体积增量与首屏/首次渲染 mermaid 的耗时。

**若 spike 失败的退路（按优先级）**：
- **CSP 需要 `'wasm-unsafe-eval'`** → 可接受，加上（只放开 WASM，不放开任意 eval）。
- **CSP 需要 `'unsafe-eval'`** → 先尝试把 mermaid 渲染移进 `<iframe sandbox="allow-scripts" srcdoc>`（沙箱内单独给一份宽松 CSP，主文档 CSP 加 `frame-src 'self' blob:`）。仍不行则**砍掉 mermaid**，记事预览只渲染普通 Markdown，把「支持 mermaid」降级为挂账项——**Tiptap 主体方案不受影响**。
- **`file://` 下动态 chunk 加载失败** → 改为静态 `import`（打进主 chunk），牺牲首屏体积换确定性；或在 `electron.vite.config.ts` 给 renderer 设 `base: './'` + `build.rollupOptions.output.inlineDynamicImports`。
- **体积超预算** → 只用 `mermaid` 的按需图表注册（`mermaid.registerExternalDiagram`）引入 flowchart / sequence / gantt / pie 四类，砍掉 cytoscape 系（mindmap / architecture）。

> spike 结论必须回写本节（追加「v0.2 变更摘要」），并在 [技术架构](../architecture/技术架构.md) 补一条破例记录（§14）。

## 6. 存储与数据流决策

### 6.1 正文一律存 Markdown，**不存 HTML**

随笔用 Tiptap WYSIWYG，最直觉的做法是 `editor.getHTML()` 存 HTML。**明确否决**，四条理由：

1. **污染 FTS 索引**（§3.4）。trigram tokenizer 会把 `<p>`、`class=`、`&nbsp;` 全部索引进去，搜索命中率与摘要质量双降。要修就得给索引加一层 HTML→text 提取，`CURRENT_INDEX_SCHEMA` 3→4，**触发所有既有用户库全量重建**——为存 HTML 付这个代价不值。
2. **破坏 FR-53 的可读性承诺**。需求文档明写「源文件（md/json）人类可读、可用文本编辑器手工修复」。一坨 `<h2>...</h2><ul><li><p>...` 不是人类可读，也不是「可用文本编辑器修复」。
3. **AI 与人工编辑口径分裂**。`add_essay` / `update_essay` 的 schema 描述是 `'Essay body'`，模型天然产出 Markdown 或纯文本（`tools.ts` L59）。若界面存 HTML，模型写的 Markdown 与界面写的 HTML 会混在同一批文件里，渲染层要写「猜格式」逻辑——这是长期债。
4. **文件膨胀**。同一段文字 HTML 比 Markdown 大 3–5 倍，而 `listEssays()` **不截断**，整字段通过 IPC 推给渲染进程（`repos.ts` L490-501）。

**决策：`essay.body` 存 Markdown**，由 `editor.getMarkdown()` 产出；打开时 `setContent(body, { contentType: 'markdown' })`。

### 6.2 FTS 索引口径**完全不变**

`docsUpsert('notes'|'essays', id, title, body)` 继续传原始 Markdown 文本。**不改 `indexdb.ts`，不升 `CURRENT_INDEX_SCHEMA`，不触发重建**。

代价：Markdown 语法字符会进索引。评估后认为可接受——
- trigram 索引下，`**重要**` 仍能搜到「重要」（trigram 滑窗覆盖），召回不受影响；
- 精确率损失仅体现在「用户搜 `div` / `strong` 会命中随笔」这类边缘情况，而这些词在中文笔记里几乎不会被搜；
- 搜索摘要会带 `**` / `#` 等字符（`repos.ts` L707 的 `snippet`）。**这是外观问题，不是正确性问题**，列入 §12 挂账，不在本期解决。

对比 HTML 方案：标签名是英文常见词，污染面大一个数量级。

### 6.3 旧数据兼容与「无损往返」验收闸（**P0**）

既有随笔是**纯文本**（用户在 textarea 里敲的，靠单个 `\n` 分行）。Markdown 的默认语义里，段落内单个换行是 **soft break，渲染时折叠成空格**。

**这意味着**：一篇旧的三行随笔，用默认配置解析后可能变成一坨连续文字，用户打开、不改动、点保存——**文件被改坏，行结构永久丢失**。这是本设计最危险的一处，必须有闸。

**缓解措施（已实测确定采用第 1 级）**：
1. **✅ 已采用**：给 `@tiptap/markdown` 配置底层 marked 的 `breaks: true`（GFM 风格：单个换行 = 硬换行）。E00 已核实 `MarkdownExtensionOptions` 暴露 `markedOptions`（`index.d.ts` L349），E03 的 `extensions.ts` 已落地 `Markdown.configure({ markedOptions: { breaks: true } })`。
2. ~~备选：预处理单换行为行尾两空格~~ —— 第 1 级已生效，不需要。
3. ~~兜底：纯文本模式加载~~ —— 第 1 级已生效，不需要。

**实测结论（2026-11-02，Node 内直接跑 `MarkdownManager` 的 parse/serialize，无需 GUI）**：

`breaks: true` 确实让旧纯文本的行结构保住——`第一行\n第二行\n第三行` 解析为 `paragraph > [text, hardBreak, text, hardBreak, text]`（三个 hardBreak 分隔的 text），**不折叠成一段**。R2 的「行结构永久丢失」这个最危险失效模式**已排除**。

但往返**不是逐字节一致**，且这个差异是本质的、无法消除的：

| 场景 | 输入 | 往返输出 | 逐字节一致？ |
|---|---|---|---|
| 旧纯文本 | `第一行\n第二行\n第三行` | `第一行  \n第二行  \n第三行` | ❌ 每行补两个尾随空格（Markdown 硬换行语法） |
| 空行分段混合 | `a\nb\n\nc\nd` | `a  \nb\n\nc  \nd` | ❌ 同上（段落末行不加，段内行加） |
| 行尾已有两空格 | `甲  \n乙` | `甲  \n乙` | ✅ |
| 含表格 | `...\n| a | b |\n| - | - |` | 表格列宽被重对齐、引用后补空行、末尾补 `\n` | ❌ |

**关键性质：往返是幂等的**（RT1===RT2===RT3，实测 7/7）。即「首次保存可能规范化一次，此后每次保存完全稳定」——这是可持续的保证。

**E05 实施阶段的补充实测（用生产装配跑通，2026-11-02）**：闸 A 6/6、闸 B 11/11、构造完好性 10/10，**全部通过**。覆盖场景包括旧纯文本（3/5/20 行、含中文标点、含空行分段）、代码块内尾随空格保留、mermaid fence 完整性、表格/任务列表/引用/高亮/分隔线/有序列表的构造完好性，以及富文本混合文档的幂等性。

一个需要记录的语义边界：用户**手写**的双空格硬换行（如 `甲  \n乙`）会被规范化为单 `\n`——语义无损（`breaks:true` 下渲染完全相同）且幂等，但字节变了。这属闸 B 范畴，不算闸 A 失败（闸 A 只保证「用户用单 `\n` 写的旧纯文本」逐字节一致，那是既有数据的真实形态）。

**归一化补丁**：读取时恒用 `breaks: true`，所以序列化产出的行尾两空格**对再解析是冗余的**（`a  \nb` 与 `a\nb` 在 breaks:true 下解析出完全相同的 doc）。因此可在 `getMarkdown()` 之后、落盘之前剥离行尾的硬换行空格，把「旧纯文本」这一最常见场景拉回**逐字节一致**。实测：加此补丁后 7 用例中 **5 个逐字节一致、7 个全幂等**；剩下 2 个 DIFF 是表格重对齐与末尾补换行——属 Markdown 规范化的正常结果，非 bug，且仍幂等。

```ts
/** 剥离行尾硬换行空格（跳过 fence 内），配合 breaks:true 让旧纯文本往返逐字节一致。
 *  放在 src/shared/ 供随笔面板在 getMarkdown() 后调用。E05 落地。 */
export function stripHardBreakSpaces(md: string): string {
  const out: string[] = []
  let fence: string | null = null
  for (const line of md.split('\n')) {
    const m = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)
    if (fence === null) {
      if (m) { fence = m[1]; out.push(line); continue }
      out.push(line.replace(/[ \t]{2,}$/, ''))
    } else {
      out.push(line) // fence 内原样保留
      if (m && m[1].charAt(0) === fence.charAt(0) && m[1].length >= fence.length) fence = null
    }
  }
  return out.join('\n')
}
```

**验收闸（已按实测重写——原「逐字节一致」措辞对富文本不成立）**：

分两个层次，都必须在 E05 通过：

> **闸 A（旧纯文本无损，P0 硬指标）**：取一篇**改造前**创建的纯文本随笔（多行、含中文标点、含空行分段、无表格），打开→不改→Ctrl+S→`git diff` 该 `.md`，**除 front matter `updated` 外正文 diff 为空**（靠 `stripHardBreakSpaces` 达成）。做不到则退回缓解措施 3（纯文本模式加载）。
>
> **闸 B（幂等，对所有内容含富文本）**：对任意随笔（含表格、mermaid、任务列表），**连续保存两次**，第二次保存后 `.md` 与第一次保存后**逐字节一致**（首次保存允许规范化，第二次必须稳定）。这是防止「每次保存都漂移」的可持续保证。

同样一轮跑记事（记事走源码 textarea，正文必然零 diff 且天然幂等，用于回归验证）。

闸 A 保「最常见的旧数据不被改坏」，闸 B 保「任何内容不会持续劣化」。二者合起来替代原来那条对富文本不成立的「一律逐字节一致」。

### 6.4 列表卡片的纯文本摘要

`NotesPanel.tsx` L58 的 `{n.content}` 与 `EssaysPanel.tsx` L56 的 `{e.body}` 是原样输出。正文变成 Markdown 后，卡片上会出现 `# 标题`、`**粗体**`、`|---|---|`、```` ```mermaid ````——不可接受。

**方案**：新增 `src/shared/mdtext.ts`，导出 `mdToText(md: string, max = 200): string`，纯字符串处理、零依赖、约 50 行：

- 剥离 fence 代码块（```` ``` ```` 之间的内容整体丢弃，mermaid 源码不该出现在摘要里）；
- 剥离 HTML 注释；
- 标题 / 引用 / 列表标记（`#`、`>`、`-`、`*`、`1.`）去掉前缀符号；
- 强调与行内代码标记（`**`、`__`、`*`、`_`、`` ` ``、`~~`）去掉；
- 链接 `[文本](url)` → `文本`；图片 `![alt](url)` → `alt`；
- 表格行 `| a | b |` → `a b`，分隔行 `|---|` 整行丢弃；
- front matter 不会出现在 row 里（`decodeMd` 已剥离），无需处理；
- 折叠连续空白，截断到 `max` 字符。

放在 `src/shared/` 而非 renderer，因为主进程将来若要给 AI 的数据摘要做同样清洗（`tools.ts` L476 把 `it.content` 塞进摘要）可以直接复用——**但本期不动主进程**，只是选址时留出这个可能。

**注意**：这是「显示层降级」，不是「内容降级」。卡片显示纯文本摘要，点编辑看到的仍是完整格式。

### 6.5 AI 工具口径不变，但 description 可以更明确

`tools.ts` 的 `add_note` / `add_essay` / `update_note` / `update_essay` 的 schema **不改**（`content` / `body` 仍是 string）。模型产出的 Markdown 会被记事预览与随笔编辑器正确渲染，这是免费的收益。

**可选的小改进**（列入 E06，非必须）：把 description 从 `'Note body'` 改为 `'Note body in Markdown (headings, lists, tables, fenced code — including ```mermaid diagrams — are rendered)'`。让模型知道可以画图。工具 description 统一英文是既有铁律（i18n 方案）。

## 7. 交互设计

### 7.1 日程抽屉（ScheduleDrawer）

**形态**：从右侧滑入的固定面板，宽 420px（`max-width: 92vw`），高度撑满视口；左侧遮罩 `rgba(0,0,0,.42)`，**不加 `backdrop-filter: blur`**（弹窗用 blur 是因为要聚焦模态内容；抽屉是非模态语义，模糊背景会让用户误以为其他区域不可用）。

**z-index**：`250`。既有约定是 `.right-top::after` = 0、`.tab` = 1、`.pop` 下拉 = 100、`.mask` 弹窗 = 200、`.daucus-pop` 轻提示 = 400（`daucus.css` L41）。250 保证抽屉盖住普通内容、且**不遮挡 toast**（保存成功的提示要能看见）。若抽屉与弹窗同时出现（理论上不会），抽屉在上——可接受。

**动画**：`transform: translateX(100%) → 0`，`0.22s cubic-bezier(.32,.72,.35,1)`；遮罩 `opacity 0→1`。`theme.ts` 的 `reduceMotion` 会全局注入 `animation: none !important`，抽屉必须用 `transition` + `animation` 之外的方式也能正常工作（即：动画关掉后面板直接出现在最终位置，不能停在 `translateX(100%)`）。**实现要点**：初始态用 class 控制（`.drawer.open`），动画由 transition 承担，`reduceMotion` 下 transition 被禁用即瞬间到位——天然满足。

**结构**（复用既有 `.frow` / `.btn` 样式，不新造表单控件）：

```
.drawer-mask.open            ← 遮罩，点击关闭
  .drawer                    ← 面板
    .drawer-h                ← 标题（edit.title.new.schedule / edit.title.schedule）+ × 关闭钮
    .drawer-b                ← 表单区，overflow-y: auto，flex: 1
      .frow  标题 *          ← input
      .frow  日期 *          ← input[type=date]（系统日期控件，FR-19/FR-51）
      .frow  时间 *          ← input[type=time]
      .frow  备注            ← textarea rows=10（原弹窗是 3，这是抽屉的主要收益）
    .drawer-f                ← 取消 + 保存（右对齐）
```

**行为**
- 打开时回填当前值；新建时日期预填 `todayIso()`（沿用 `ItemEditModal.tsx` L46 的既有口径，注释「省去用户翻日历」）。
- 校验与错误文案完全沿用：标题空 → `edit.field.titleRequired`；日期或时间空 → `edit.field.dayTimeRequired`。
- 保存：`schCreate` / `schUpdate` → `refreshData()` → `toast(t('edit.saved'))` → **关闭抽屉**（日程是短操作，保存即走，不像写作页签要留着）。
- Esc 关闭（`onMount` 挂 keydown，`onCleanup` 摘除，同 `ItemEditModal.tsx` L65-71）。
- 点遮罩关闭。
- **未保存改动关闭前确认**：日程表单短，但误关仍会丢备注。若任一字段与打开时的快照不同 → `daucusConfirm`（`editor.discard.*` 键）。
- 焦点：打开后自动聚焦标题输入框（新建时）或备注（编辑时不必抢焦点）。

**明确不做**：抽屉里不放删除 / 锁定按钮。FR-37 规定这些操作在列表项悬停时出现，抽屉再加一套会造成两个入口的状态同步问题。相关 i18n 键（`edit.delete*`、`edit.lock/unlock`）保持现状（它们在别处或尚未使用，不由本设计处置）。

### 7.2 记事 Markdown 页签（NoteEditPanel）

**布局**：占满 `.tab-content`。顶部一条工具行，下方左右分栏（`grid-template-columns: 1fr 1fr`，中间 1px 分隔线用 `--border-soft`）。

```
.editor-head                                    ← 标题输入框（大号、无边框、占满宽度）+ 右侧按钮组
  [标题 input ....................................]  [预览开关] [保存] [×关闭]
.editor-split
  .editor-src            |  .editor-preview
  <textarea>             |  Tiptap editable:false 实例
  等宽字体 var(--mono)   |  .vditor-reset 等价的排版样式（自写 .md-body）
  行号（可选，非目标）   |  mermaid 图表在此渲染
```

**分栏比例可拖拽**？**不做**（非目标）。1:1 固定，窗口窄时（`< 900px`）自动折叠为「源码 / 预览」二选一的 tab 切换（用 CSS media query + 一个 signal，不用 JS 测量）。

**预览同步**：源码 textarea 的 `onInput` → debounce **250ms** → `previewEditor.commands.setContent(src, { contentType: 'markdown' })`。
- 不做滚动同步（成本高、收益低，非目标）。
- 不做语法高亮的源码着色（textarea 做不到；要做得换 CodeMirror，违背「共用一套内核」的初衷）。源码区就是朴素等宽文本，这是刻意选择。

**mermaid 提示**：源码区 placeholder 用 `editor.mdHint`（「支持 Markdown；```mermaid 代码块会渲染成图表」）。NFR-04 要求说明性文字集中在页面顶部——所以 placeholder 只写一句，不在编辑器下方另设说明区。

**保存**：`noteCreate` / `noteUpdate` → `refreshData()` → toast。**页签不关闭**（写作场景要能继续改），但：
- 新建保存成功后，页签从「新建」态转为「编辑 id=N」态：`itemId` 就地写入 Tab（**不新开页签**），标题从 `tab.noteedit.new` 改为 `tab.noteedit` + `{title}`。
- 保存后**不重新 setContent**（避免光标跳到开头 / 选区丢失）。编辑器内容就是真相源。

### 7.3 随笔富文本页签（EssayEditPanel）

**布局**：单栏，正文铺满可用宽度（**不限宽、不居中**——按大屏设计，右栏本身已是分栏布局的一部分，再限宽居中会留大片空白），顶部工具栏。

```
.editor-head        ← 标题 input + [保存] [×关闭]
.editor-toolbar     ← position: sticky; top: 0; background: var(--bg-elev); z-index: 5
  B  I  U  S  |  H1 H2 H3  |  • 列表  1. 列表  ☑ 任务  |  " 引用  </> 代码块  ― 分隔线  |  表格  链接  高亮
.editor-body        ← Tiptap editable:true，.ProseMirror 容器，min-height: 60vh
```

**工具栏实现**：手写按钮组（Tiptap v3 的开源部分不含现成 UI 组件）。每个按钮：
```tsx
<button
  class={ed()?.isActive('bold') ? 'tb on' : 'tb'}
  disabled={!ed()?.can().chain().focus().toggleBold().run == null}
  onClick={() => ed()?.chain().focus().toggleBold().run()}
  title={t('editor.toolbar.bold')}
>{/* lucide 图标 */}</button>
```
`class` 与 `disabled` 的响应式来自 `rev()` 信号（§5.2）——需要在 JSX 里读一次 `rev()` 建立依赖（用一个 `createMemo(() => { rev(); return ed()?.isActive('bold') })`）。

**图标**：全部走 `src/renderer/icon.tsx` 的 lucide 子路径导入约定（`import Bold from 'lucide-solid/icons/bold'`）。需新增导入：`Bold / Italic / Underline / Strikethrough / Heading1 / Heading2 / Heading3 / List / ListOrdered / ListTodo / Quote / Code / Minus / Table / Link / Highlighter`。约 16 个图标，按既有约定子路径导入以保持 tree-shaking。

**表格**：`TableKit` 提供插入/删除行列的操作，但**没有 UI**。工具栏只放「插入表格」，行列增删通过 ProseMirror 的表格内右键？**不做菜单**——改为：光标在表格内时，工具栏右侧出现一组表格操作按钮（`Show when={ed()?.isActive('table')}`：加行、加列、删行、删列、删表格）。这是条件显示，不占常态空间。

**链接**：点「链接」按钮 → `daucusForm({ title: t('editor.link.title'), fields: [{ name: 'href', label: t('editor.link.label'), value: 当前链接或 '', placeholder: 'https://', required: true }] })` → 非 null 则 `setLink({ href })`；选中文字已有链接时 `value` 回填当前 href（`ed()?.getAttributes('link').href`）。**渲染出的链接点击行为**：`Link.configure({ openOnClick: false })` + `editorProps.handleDOMEvents.click` 里判断目标是否 `<a>` → 走 `api().webOpenExternal(href)`（系统浏览器）。**绝不让 Electron 内导航**——`联网检索能力设计` §2 已确立「不做内嵌浏览器」的边界。

> daucus 组件库只有 `daucusAlert` / `daucusConfirm` / `daucusForm` / `daucusToast` 四个入口（`src/renderer/daucus/store.ts` L47/L52/L57/L103），**没有 prompt**，故链接输入用 `daucusForm` 单字段实现。

**Markdown 快捷键**：Tiptap 的 `inputRules` 已支持 `# ` → H1、`> ` → 引用、`- ` → 列表、`` ` `` → 行内代码等。这些在 WYSIWYG 下自然生效，无需额外工作。

**保存 / 关闭 / 陈旧检测**：与 §7.2 相同口径。

### 7.4 页签体系扩展

**`src/preload/types.ts` L4-8**：
```ts
export type TabKind =
  | 'home'
  | 'schedule' | 'notes' | 'essays' | 'search' | 'webresult'
  | 'noteedit' | 'essayedit'                                   // ← 新增
  | 'settings' | 'personal' | 'prefs' | 'models' | 'about'
  | 'trash'
```

**`src/renderer/store.ts` 的 `Tab` 接口**（L40-50）新增三个字段：
```ts
export interface Tab {
  id: number
  kind: TabKind
  titleKey: string
  titleParams?: Record<string, string | number>
  query?: string
  msgId?: number
  /** 编辑页签专用：正在编辑的对象 id；null = 新建（尚未落库） */
  itemId?: number | null
  /** 新建页签的预填草稿（联网结果「存为记事/随笔」用），仅 itemId 为 null 时有意义 */
  draft?: { title?: string; body?: string }
  /** 有未保存改动（驱动页签上的脏标记；由面板写入） */
  dirty?: boolean
}
```

**`openTab` 重构为对象参数**。现在是 5 个位置参数（`openTab(kind, titleKey, query?, titleParams?, msgId?)`），再加 `itemId` / `draft` 会变成 7 个——不可维护。改为：

```ts
export interface OpenTabSpec {
  kind: TabKind
  titleKey: string
  titleParams?: Record<string, string | number>
  query?: string
  msgId?: number
  itemId?: number | null
  draft?: { title?: string; body?: string }
}
export function openTab(spec: OpenTabSpec): number   // 返回 tab id（编辑面板需要）
```

调用点需同步改（约 15 处，含 `store.ts` L451 的 `chat:done` 事件转发、`TabBar.tsx` 的 `openSettingsTab`、各面板的「打开 XX 页签」、`tools.ts` 产出的 `OpenTab` 结构）。**`OpenTab`（preload 类型，主进程→渲染进程的契约）不改**，在 `store.ts` L451 的转换处做适配即可，避免动主进程。

**去重规则**（替换 L159）：

```ts
function findReusable(list: Tab[], spec: OpenTabSpec): Tab | undefined {
  if (spec.kind === 'noteedit' || spec.kind === 'essayedit') {
    // 编辑页签按 kind + itemId 去重：同一篇只开一个页签，不同篇可并存
    if (spec.itemId != null) return list.find((t) => t.kind === spec.kind && t.itemId === spec.itemId)
    // 新建页签：仅当已有的新建页签**不脏**时复用（脏则新开，避免覆盖用户草稿）
    return list.find((t) => t.kind === spec.kind && t.itemId == null && t.dirty !== true)
  }
  // 其余页签维持既有 kind + query 口径（FR-16）
  const q = spec.query ?? null
  return list.find((t) => t.kind === spec.kind && (t.query == null ? q == null : t.query === q))
}
```

复用一个**已存在且干净**的新建页签时，若本次带了 `draft`，需要把 draft 灌进去（`setTabs` 更新该 tab 的 `draft`，面板用 `createEffect` 监听并 setContent）。

**新增 `updateTab`**（现有 `updateActiveTab` L186-194 硬编码了 `query`，不适用）：
```ts
export function updateTab(id: number, patch: Partial<Omit<Tab, 'id' | 'kind'>>): void {
  setTabs(tabs().map((t) => (t.id === id ? { ...t, ...patch } : t)))
}
```
用途：面板内标题输入变化时更新 `titleParams.title`（页签标题实时跟随）、保存时写 `dirty: false`、新建转编辑时写 `itemId`。

**`WorkPane.tsx`** 新增两个 Match：
```tsx
<Match when={tab().kind === 'noteedit'}>
  <NoteEditPanel tabId={tab().id} itemId={tab().itemId ?? null} draft={tab().draft} />
</Match>
<Match when={tab().kind === 'essayedit'}>
  <EssayEditPanel tabId={tab().id} itemId={tab().itemId ?? null} draft={tab().draft} />
</Match>
```
`tabId` 必传：面板要调 `updateTab(tabId, ...)` 更新自己的标题与脏标记。

**`icon.tsx` 的 `TAB_ICONS`**（L106-119，`Record<TabKind, ...>` 强制穷尽）：
```ts
noteedit: NotebookPen,   // 与 notes 同图标（语义一致，靠标题区分）
essayedit: PenLine,
```
`TabBar.tsx` 的 `countOf(kind)`（L7-13）只对 `schedule/notes/essays/trash` 返回数字，编辑页签**不会**误显示计数徽标——无需改动，但要回归验证。

**脏标记显示**：`TabBar.tsx` 的页签渲染里，在标题后加一个 `<Show when={tab.dirty}><span class="dot">•</span></Show>`（或把关闭 × 换成 •，hover 时再显示 ×，这是常见做法且更省空间）。**采用后者**：`.tab .x` 在 `dirty` 时渲染为 `•`，hover 该页签时切回 `×`。

**关闭脏页签需确认**：`closeTab(id)` 现在是无条件关闭（L173-183）。改为：
```ts
export async function closeTab(id: number): Promise<void> {
  if (id === HOME_TAB.id) return
  const tab = tabs().find((t) => t.id === id)
  if (tab?.dirty) {
    const ok = await daucusConfirm({
      title: t('editor.discard.title'), message: t('editor.discard.msg'),
      okText: t('editor.discard.ok'), cancelText: t('daucus.cancel'), kind: 'warn'
    })
    if (!ok) return
  }
  // ... 既有逻辑
}
```
`closeTab` 变 async，调用点（`TabBar.tsx` 的 `onClick`）需 `void closeTab(...)`。

### 7.5 编辑器 store 状态

**删除 `editingItem` 及其三个函数**（`store.ts` L102-118），替换为：

```ts
/* ================= 日程抽屉 ================= */
/** 正在编辑的日程 id；null = 抽屉关闭；'new' = 新建 */
export const [drawerScheduleId, setDrawerScheduleId] = createSignal<number | 'new' | null>(null)
export function openScheduleDrawer(id: number | null): void { setDrawerScheduleId(id ?? 'new') }
export function closeScheduleDrawer(): void { setDrawerScheduleId(null) }

/* ================= 记事 / 随笔编辑页签 ================= */
export function openNoteEditor(id: number | null, draft?: { title?: string; body?: string }): void {
  openTab({ kind: 'noteedit', titleKey: id == null ? 'tab.noteedit.new' : 'tab.noteedit',
            itemId: id, ...(draft ? { draft } : {}) })
}
export function openEssayEditor(id: number | null, draft?: { title?: string; body?: string }): void {
  openTab({ kind: 'essayedit', titleKey: id == null ? 'tab.essayedit.new' : 'tab.essayedit',
            itemId: id, ...(draft ? { draft } : {}) })
}
```

`EditKind` 类型可删除（不再有共用的编辑态）。`deleteAllUserData`（L252）里的 `setEditingItem(null)` 改为 `setDrawerScheduleId(null)`（页签已由 L250 的 `setTabs([HOME_TAB])` 清掉）。

`App.tsx` 挂载点：
```tsx
{/* 日程抽屉（xp07 E01）：替换原 ItemEditModal 的日程分支 */}
<Show when={drawerScheduleId() != null}>
  <ScheduleDrawer />
</Show>
```
`ItemEditModal.tsx` 在 E05 完成后**整个文件删除**（不保留兼容层——按项目「不做 backwards-compatibility hack」的既定风格）。

### 7.6 陈旧数据检测（编辑页签是长生命周期，必须处理）

原弹窗打开几秒就关，数据竞争窗口可忽略。编辑页签可能开着半小时，期间：
- AI 通过对话改了同一篇（`update_note` / `update_essay`）→ `refreshData()` 后 store 里的 row 变了；
- 用户在文件管理器里手工改了 `.md`（FR-53 明确支持）→ 下次 `refreshData()` 时变了。

此时用户点保存会**静默覆盖**对方的修改。

**方案（轻量，不做冲突合并 UI）**：
- 面板打开时记下 `const openedAt = row?.updated ?? 0`；
- `createEffect` 监听 store 中该 id 的 row，若 `row.updated !== openedAt` → 置 `stale()` 为 true；
- 编辑器顶部显示一条 `--warn` 色横幅：`editor.stale.msg`（「这条{what}在你编辑期间被改动过，继续保存会覆盖」），右侧两个按钮：`editor.stale.reload`（丢弃本地改动，重新 setContent）/ `editor.stale.overwrite`（照常保存）；
- 横幅出现时**不阻断编辑**，只提示。

这是「诚实告知 + 让用户决定」，符合项目一贯的处理风格（对比 FR-63d 的联网前询问、FR-62 的回收站兜底）。

### 7.7 只读模式与锁定

- **只读模式**（`system().readonly`，FR-57/FR-60d）：各面板的「新增」与「编辑」按钮**已经**用 `ro()` 禁用（`NotesPanel.tsx` L9/L36/L73 等），入口被堵住。编辑面板内再加一道防御：`editable: !ro()` + 保存按钮 `disabled`。理由：页签可能在进入只读模式**之前**就已打开（改换数据目录到只读位置），此时面板还活着。
- **锁定对象**（FR-60）：列表里的编辑按钮已禁用，无法打开。若通过陈旧检测发现对象在编辑期间被锁定，保存会收到 `ITEM_LOCKED` → 既有 `errText(e)` toast 路径已覆盖，无需新代码。
- **锁定/解锁操作在编辑页签内进行？** 不做（同 §7.1 的理由）。

### 7.8 键盘

| 快捷键 | 作用域 | 行为 |
|---|---|---|
| `Ctrl+S` / `Cmd+S` | 编辑页签 | 保存（阻止 Electron 默认行为） |
| `Ctrl+B/I/U` | 随笔编辑器 | Tiptap 内置 |
| `Esc` | 日程抽屉 | 关闭（脏则确认） |
| `Esc` | 编辑页签 | **不关闭页签**（写作中误触代价太高）；仅在抽屉/弹窗生效 |
| `Ctrl+W` | — | 不劫持（Electron 层未注册，维持现状） |

## 8. 主题与样式（NFR-05）

**铁律**：颜色一律 `var(--*)`，不硬编码任何色值。可用令牌（由 `theme.ts` 的 `deriveMap()` 产出，L100-127）：
`--bg --bg-elev --bg-elev-2 --bg-hover --border --border-soft --text --text-muted --text-dim --accent --accent-hover --accent-soft --accent-border --accent-glow --accent-2 --danger --success --warn --warn-soft --warn-border --info --shadow --shadow-sm --radius --radius-sm --radius-lg --font --mono`

**新增 CSS 段落**（追加到 `styles.css`，插在既有 `.mask`/`.modal` 段之后，L721 附近）：

```
/* ---- 抽屉（xp07） ---- */
.drawer-mask / .drawer / .drawer-h / .drawer-b / .drawer-f / @keyframes 无（用 transition）

/* ---- 编辑器页签（xp07） ---- */
.editor-head / .editor-title-input / .editor-split / .editor-src / .editor-preview
.editor-toolbar / .tb / .tb.on / .tb:disabled / .editor-body / .editor-stale

/* ---- Markdown 渲染排版（记事预览 + 随笔正文共用） ---- */
.md-body h1..h6 / p / ul / ol / blockquote / pre / code / table / th / td
.md-body img / a / hr / .task-list-item / mark
.md-mermaid / .md-mermaid-err

/* ---- ProseMirror 必需样式 ---- */
.ProseMirror:focus { outline: none }
.ProseMirror p.is-editor-empty:first-child::before { content: attr(data-placeholder); ... }
.ProseMirror table .selectedCell / .column-resize-handle
```

**关键**：`.md-body` 这套排版样式必须同时作用于**记事预览的只读 Tiptap** 与**随笔的可编辑 Tiptap**——这是「共用一套内核」在样式层的体现。ProseMirror 输出的 DOM 结构（`<p>` `<h1>` `<ul><li>` `<blockquote>` `<pre><code>` `<table>`）是稳定的，一套 CSS 覆盖两边。

**mermaid 的 SVG 配色**：无法用 CSS 变量（mermaid 生成内联 fill/stroke）。方案见 §5.4：渲染前 `getComputedStyle` 读取令牌值 → 映射到 `themeVariables` → 主题变化时重渲染。**这是 NFR-05 的一个受控例外，需在代码注释中说明原因。**

**`.ProseMirror` 的最小高度**：`min-height: 60vh`，否则点空白处无法聚焦（ProseMirror 的点击区只有内容高度）。

## 9. i18n

**铁律**：界面文案必须走 `t(key)`；四份词典（`zh-CN` / `en` / `fr` / `ru`）**键集必须对称**；收尾跑 `node tools/check-i18n-keys.mjs`（注意：该脚本**未挂在 package.json scripts 里**，需手动执行）。

`t()` 的行为（`i18n.ts` L70-85）：缺键返回裸 key（不抛异常）；插值 `{name}` 缺参数时原样保留。

**新增键清单（zh-CN 值）**：

```
/* 页签标题 */
'tab.noteedit':            '记事：{title}'
'tab.noteedit.new':        '新建记事'
'tab.essayedit':           '随笔：{title}'
'tab.essayedit.new':       '新建随笔'

/* 编辑器通用 */
'editor.preview':          '预览'
'editor.source':           '源码'
'editor.mdHint':           '支持 Markdown；```mermaid 代码块会渲染成图表'
'editor.titlePlaceholder': '无标题'
'editor.empty':            '开始写…'
'editor.mermaid.err':      '图表语法错误：{msg}'
'editor.mermaid.loading':  '渲染中…'

/* 工具栏（title 属性） */
'editor.tb.bold':          '加粗'
'editor.tb.italic':        '斜体'
'editor.tb.underline':     '下划线'
'editor.tb.strike':        '删除线'
'editor.tb.h1':            '一级标题'
'editor.tb.h2':            '二级标题'
'editor.tb.h3':            '三级标题'
'editor.tb.bullet':        '无序列表'
'editor.tb.ordered':       '有序列表'
'editor.tb.task':          '任务列表'
'editor.tb.quote':         '引用'
'editor.tb.code':          '代码块'
'editor.tb.hr':            '分隔线'
'editor.tb.table':         '插入表格'
'editor.tb.link':          '链接'
'editor.tb.highlight':     '高亮'
'editor.tb.addRow':        '插入行'
'editor.tb.addCol':        '插入列'
'editor.tb.delRow':        '删除行'
'editor.tb.delCol':        '删除列'
'editor.tb.delTable':      '删除表格'
'editor.link.title':       '插入链接'
'editor.link.label':       '链接地址'
'editor.link.placeholder': 'https://'

/* 未保存 / 陈旧 */
'editor.discard.title':    '放弃未保存的修改？'
'editor.discard.msg':      '关闭后当前内容将丢失。'
'editor.discard.ok':       '放弃'
'editor.stale.msg':        '这条{what}在你编辑期间被改动过，继续保存会覆盖对方的修改。'
'editor.stale.reload':     '重新载入'
'editor.stale.overwrite':  '覆盖保存'
```

**复用既有键**（不新增）：`edit.title.schedule` / `edit.title.new.schedule` / `edit.field.title` / `edit.field.day` / `edit.field.time` / `edit.field.detail` / `edit.field.detailPlaceholder` / `edit.field.titleRequired` / `edit.field.dayTimeRequired` / `edit.saved` / `edit.saving` / `edit.field.titlePlaceholder` / `common.save` / `common.cancel` / `daucus.cancel` / `kind.notes` / `kind.essays`。

**可能被淘汰的键**：`edit.title.notes` / `edit.title.essays` / `edit.title.new.notes` / `edit.title.new.essays` / `edit.field.body` / `edit.field.bodyPlaceholderNotes` / `edit.field.bodyPlaceholderEssays` —— 随 `ItemEditModal` 删除而失去唯一使用者。`check-i18n-keys.mjs` **只报「使用中但词典缺失」与「四语不对称」，不报「词典有但没人用」**，因此这些键不会导致脚本失败；仓库里另有一次性脚本 `tools/check-i18n-unused.mjs`（标注「用完可删」，只扫 zh-CN）可用来列出死键。**决定：一并删除**（保持词典整洁），删除时四份词典同步删，删后跑一次 `check-i18n-unused.mjs` 复核。

**四语工作量**：约 45 个新键 × 4 语言。fr / ru 词典按 i18n 方案的既有回退策略处理（回退 en），但**键必须存在**（对称性检查是硬性的）。

## 10. 代码落点与文件清单

```
megalith/
├── package.json                          [改] 新增 5–6 个 tiptap 包 + mermaid
├── src/
│   ├── shared/
│   │   └── mdtext.ts                     [新] mdToText() 纯文本摘要提取（§6.4）
│   ├── preload/
│   │   └── types.ts                      [改] TabKind += 'noteedit' | 'essayedit'
│   └── renderer/
│       ├── store.ts                      [改] Tab 加 itemId/draft/dirty；openTab 改对象参数；
│       │                                        新增 updateTab / openNoteEditor / openEssayEditor /
│       │                                        drawerScheduleId 系列；删除 editingItem 系列；
│       │                                        closeTab 加脏确认
│       ├── App.tsx                       [改] ItemEditModal → ScheduleDrawer
│       ├── icon.tsx                      [改] TAB_ICONS += noteedit/essayedit；新增 ~16 个工具栏图标导入
│       ├── styles.css                    [改] 追加抽屉 / 编辑器 / .md-body / ProseMirror 样式段
│       ├── editor/                       [新目录]
│       │   ├── useTiptap.ts              [新] Solid 适配层（§5.2）
│       │   ├── extensions.ts             [新] buildExtensions() 共享装配（§5.3）
│       │   ├── MermaidCodeBlock.ts       [新] CodeBlock 扩展 + NodeView（§5.4）
│       │   ├── mermaid.ts                [新] ensureMermaid() 惰性单例 + syncMermaidTheme()
│       │   └── Toolbar.tsx               [新] 随笔工具栏（条件显示表格操作组）
│       ├── components/
│       │   ├── ItemEditModal.tsx         [删] E05 完成后整文件删除
│       │   ├── ScheduleDrawer.tsx        [新] §7.1
│       │   ├── TabBar.tsx                [改] 脏标记 •/× 切换；closeTab 改 void
│       │   ├── WorkPane.tsx              [改] += 2 个 Match
│       │   └── panels/
│       │       ├── NoteEditPanel.tsx     [新] §7.2 记事 Markdown 双栏
│       │       ├── EssayEditPanel.tsx    [新] §7.3 随笔富文本
│       │       ├── NotesPanel.tsx        [改] 触发点 + mdToText 摘要
│       │       ├── EssaysPanel.tsx       [改] 触发点 + mdToText 摘要
│       │       ├── SchedulePanel.tsx     [改] 触发点
│       │       ├── HomePanel.tsx         [改] 触发点（L320）
│       │       └── WebResultPanel.tsx    [改] saveAs() 走新页签（L43-50）
│       └── i18n/{zh-CN,en,fr,ru}.ts      [改] §9 键清单，四语对称
└── (可选) src/main/llm/tools.ts          [改] add_note/add_essay description 提 Markdown（§6.5，非必须）
```

**编辑器面板的共享逻辑**（标题输入、保存流程、脏标记、陈旧检测、关闭确认）在 `NoteEditPanel` 与 `EssayEditPanel` 间高度重合。**是否抽 `useItemEditor()` hook？** 决定：**先不抽**。两个面板的正文读写方式差异很大（textarea vs Tiptap），过早抽象会产生一个充满 `if (kind === ...)` 的假抽象。E04/E05 各写一遍，等两边都稳定后（后续批次）再评估。这符合项目「三行重复代码好过一个过早的抽象」的既定风格。

## 11. 实施批次

| 批次 | 内容 | 前置 | 可独立验证 |
|---|---|---|---|
| **E00** | **spike：依赖安装 + CSP/体积/`file://` chunk 三项实测**（§5.5），结论回写本文档与选型记录 | — | 是（临时面板渲染出一张 mermaid 图 + 生产模式跑通） |
| **E01** | 编辑器内核：`useTiptap.ts` / `extensions.ts` / `MermaidCodeBlock.ts` / `mermaid.ts` / `.md-body` 样式 | E00 通过 | 是（一个不进主干的 demo 面板） |
| **E02** | **日程抽屉**：`ScheduleDrawer.tsx` + store 抽屉态 + 3 个触发点 + CSS + 从 `ItemEditModal` 摘掉日程分支（暂留记事/随笔走旧弹窗） | — （**与 E00/E01 完全无依赖，可并行**） | 是（`npm run typecheck && npm run build` + 手工点验） |
| **E03** | **页签体系扩展**：`TabKind` / `Tab` / `openTab` 对象参数重构 / `updateTab` / `WorkPane` / `TAB_ICONS` / `TabBar` 脏标记 / `closeTab` 确认 | — | 是（用一个占位面板验证多开、去重、标题跟随、关闭确认） |
| **E04** | **记事 Markdown 页签**：`NoteEditPanel.tsx` + `mdtext.ts` + `NotesPanel` 摘要与触发点 | E01 E03 | 是 |
| **E05** | **随笔富文本页签**：`EssayEditPanel.tsx` + `Toolbar.tsx` + `EssaysPanel` + **删除 `ItemEditModal.tsx`** + 清理 `editingItem` 系列 + 淘汰词典键 | E01 E03 E04（共享 `.md-body` 与陈旧检测的实现经验） | 是 |
| **E06** | **收尾**：`WebResultPanel.saveAs()` 改造 + i18n 四语补全 + `tools/check-i18n-keys.mjs` 通过 + 需求文档 FR-14/16/51/63b 回改 + 技术架构补破例条目 + §6.3 验收闸实测 + `tools.ts` description（可选） | E02–E05 | 是 |

**并行建议**：E02（日程抽屉）与 E00/E01（编辑器内核）无耦合，可以两条线同时推进——E02 能最快让用户感受到「操作区域变大」，且零第三方依赖风险。

## 12. 风险与挂账

| # | 风险 / 挂账 | 等级 | 处置 |
|---|---|---|---|
| R1 | **mermaid 与现有 CSP 冲突**（依赖链中某处用 eval / WASM） | **高** | E00 spike 实测；退路见 §5.5（`'wasm-unsafe-eval'` → sandboxed iframe → 砍 mermaid） |
| R2 | **旧随笔无损往返失败**（单换行被折叠成空格，保存即改坏文件） | **高** | §6.3 三级缓解 + 硬性验收闸（diff 只允许 `updated` 变化） |
| R3 | `@tiptap/markdown` 标注 **Beta**，API 可能变动 | 中 | 版本全部钉死 3.32.x；备选 `tiptap-markdown@0.9.0`（markdown-it 系，peer 宽松） |
| R4 | **asar 体积增量**（mermaid dist + tiptap 全套） | 中 | E00 实测；超 8MB 则按需注册图表类型（砍 cytoscape 系） |
| R5 | `openTab` 改对象参数需同步约 15 处调用点，含 `chat:done` 事件转发 | 中 | `OpenTab`（IPC 契约）不动，只在 `store.ts` L451 适配；typecheck 会兜住所有遗漏 |
| R6 | **搜索摘要出现 Markdown 语法字符**（`snippet()` 直出） | 低 | §6.2 已论证不值得动索引；挂账，将来若做则升 `CURRENT_INDEX_SCHEMA` 并全量重建 |
| R7 | ProseMirror 在 Solid 的严格模式 / 细粒度响应式下的 DOM 归属冲突 | 低 | Tiptap 自己管理 `element` 内部 DOM，Solid 不得在容器内插入响应式节点（容器必须是空的 `<div ref>`） |
| R8 | 两个 Tiptap 实例（记事预览 + 随笔编辑器）同时存在时的内存 | 低 | 预览实例在 debounce 间隙空闲；页签切换会卸载非活动面板（`WorkPane` 的 `Switch` 只渲染活动页签）→ 天然回收 |
| R9 | **mermaid 图表成为间接 prompt 注入路径**（AI 写入带 `click` 指令的图表） | 低 | `securityLevel: 'strict'` 禁用交互指令 + DOMPurify 转义标签（§5.4） |
| R10 | 挂账：源码区无语法高亮、无行号、无滚动同步 | — | 明确非目标（§7.2），将来若要则替换 textarea 为 CodeMirror 6 |
| R11 | 挂账：正文内插入本地图片 | — | 非目标（§2），需另立设计（附件引用格式 + md 内路径 + 生命周期） |
| R12 | 挂账：数学公式渲染 | — | 非目标（§2） |
| R13 | 挂账：自动保存 / 版本历史 | — | 非目标（§2）；脏标记 + 关闭确认已覆盖主要丢失场景 |

## 13. 完成定义（验收清单）

**构建与静态检查**
- [ ] `cd megalith && npm run typecheck` 通过（node + web 两段）
- [ ] `npm run build` 通过，`out/renderer` 体积增量记录在案（对比 E00 前的基线）
- [ ] `node tools/check-i18n-keys.mjs` 通过（四语键集对称、无缺失使用中键）
- [ ] `ItemEditModal.tsx` 已删除，全仓 grep `editingItem` / `openEditItem` / `openNewItem` **零命中**
- [ ] 打包产物（`npm run package:win`）中 mermaid chunk 能加载（**不能只验开发模式**）

**日程抽屉**
- [ ] 日程页签「新增」→ 右侧滑入抽屉，日期预填今天，标题自动聚焦
- [ ] 日程列表项铅笔按钮 / 首页今日日程卡片的编辑按钮 → 抽屉打开且字段回填正确
- [ ] 备注文本域可见行数 ≥ 10（原弹窗为 3）
- [ ] Esc / 点遮罩 / × 三种方式均可关闭；有未保存改动时弹确认
- [ ] 保存后 `refreshData()`，列表即时更新，toast「已保存」，抽屉关闭
- [ ] 只读模式下抽屉不可打开（入口禁用）且保存按钮禁用；锁定项编辑按钮禁用

**记事 Markdown 页签**
- [ ] 记事列表「新增」/ 铅笔 → 开新页签（不是弹窗），页签标题「新建记事」/「记事：{标题}」
- [ ] **同时打开两篇不同记事 → 两个页签并存**；重复点同一篇 → 复用已有页签不新开
- [ ] 标题输入时页签标题实时跟随
- [ ] 左源码右预览，250ms debounce 后预览更新
- [ ] 写入 ```` ```mermaid ```` flowchart → 预览渲染出 SVG；语法错误 → 显示错误文案且不崩溃、不清空上一次成功的图
- [ ] 保存后文件内容与 textarea **逐字节一致**（§6.3 验收闸）
- [ ] 记事卡片显示 `mdToText` 摘要，不出现 `#` / `**` / `` ``` `` / 表格分隔线
- [ ] Ctrl+S 保存；脏页签显示 •，点 × 弹确认
- [ ] 窗口宽度 < 900px 时分栏折叠为源码/预览二选一

**随笔富文本页签**
- [ ] 随笔列表「新增」/ 铅笔 → 开新页签，Tiptap 可编辑，工具栏齐全
- [ ] 工具栏各按钮的 active 态随光标位置正确变化（在粗体文本内 → B 高亮）
- [ ] `# ` / `> ` / `- ` / `` ` `` 等 Markdown 输入规则生效
- [ ] 插入表格后可加/删行列；光标离开表格时这组按钮消失
- [ ] 插入链接后点击 → **系统默认浏览器**打开（不在应用内导航）
- [ ] mermaid 代码块（通过工具栏「代码块」+ 手动改语言为 mermaid，或粘贴）能渲染
- [ ] **§6.3 验收闸**：改造前的旧随笔，打开→不改→保存，`.md` 文件 diff 只有 `updated` 一行
- [ ] 保存后 `essay.body` 是 Markdown 而非 HTML（打开 `.md` 文件肉眼确认）
- [ ] 随笔卡片显示 `mdToText` 摘要

**页签与状态**
- [ ] 关闭脏页签弹确认，取消则页签保留且内容不丢
- [ ] 关闭当前活动编辑页签 → 自动激活相邻页签（FR-17）
- [ ] 「删除全部数据」后所有编辑页签与抽屉状态清空
- [ ] 联网结果页签「存为记事」/「存为随笔」→ 开新编辑页签且标题与正文已预填（FR-63b）
- [ ] 已有新建页签为脏时，再点「存为记事」→ 新开一个页签，不覆盖草稿

**AI 与索引回归**
- [ ] AI `add_note` / `add_essay` 写入的 Markdown 在两个编辑器里渲染正确
- [ ] AI `update_note` / `update_essay` 改一篇正在编辑页签里打开的对象 → 陈旧横幅出现，「重新载入」/「覆盖保存」均按预期工作
- [ ] 全文搜索能搜到记事/随笔正文中的中文词（trigram 召回未因 Markdown 语法退化）
- [ ] `CURRENT_INDEX_SCHEMA` **未变**（仍为 3），既有用户库启动时**不触发全量重建**
- [ ] `manifest.formatVersion` **未变**（仍为 2）

**主题与多语言**
- [ ] 四套预设主题（深色/浅色/松烟/暮紫）+ 一个自定义主题下，抽屉、编辑器、工具栏、`.md-body` 排版、mermaid 图表配色全部正常（无硬编码色值导致的对比度崩坏）
- [ ] `reduceMotion` 开启时抽屉瞬间到位（不停在 `translateX(100%)`）、编辑器动画不闪
- [ ] 切换界面语言（zh-CN / en / fr / ru）→ 页签标题、工具栏 title、抽屉标签、所有提示文案即时刷新，无裸 key 泄漏

## 14. 需求文档与选型记录的回改点

**`rdoc/requirements/主界面需求文档.md`**

- **FR-51（L142）整条重写**：
  > **FR-51** 编辑对象按性质分三种载体：**日程以右侧抽屉进行**（改日期/时间/标题/备注，备注文本域显著加高；Esc / 点遮罩 / × 可关闭；有未保存改动时关闭前确认）；**记事以独立页签的 Markdown 编辑器进行**（左源码右预览，预览支持 mermaid 图表渲染）；**随笔以独立页签的富文本编辑器进行**（Tiptap 所见即所得 + 工具栏）。字段预填当前值，保存后即时刷新并同步全文索引，页签保持打开（日程除外，保存即关闭）。日程日期用系统日期控件，存 ISO 日期（见 FR-19）。记事与随笔正文**一律以 Markdown 落盘**（FR-53 的人类可读承诺不破），富文本编辑器负责 Markdown ↔ 文档模型的双向转换。
- **FR-14（L74）**：页签类型枚举加「记事编辑页、随笔编辑页」。
- **FR-16（L76）** 追加：
  > 编辑页签按「类型 + 对象 id」区分复用（同一篇只开一个页签，不同篇可并存）；**新建**编辑页签在该类型已有的新建页签**无未保存改动**时复用，否则新开一个（不覆盖用户草稿）。
- **FR-17（L77）** 追加：编辑页签有未保存改动时显示脏标记，关闭前二次确认。
- **FR-63b（L226）**：「点击弹既有编辑弹窗（预填标题与整理稿 + 来源）」改为「点击打开对应的编辑页签（预填标题与整理稿 + 来源）」。
- **FR-37（L139）** 补一句：编辑入口指向的载体按 FR-51 区分（日程抽屉 / 记事与随笔页签）。
- **NFR** 追加一条（建议 NFR-06）：正文编辑器不引入 native 依赖，全部为纯 JS，不破坏三平台一键打包（呼应技术架构的破例硬约束）。
- **§7 边界（本期不做）** 追加：源码区语法高亮与滚动同步、正文内插入本地图片、数学公式渲染、自动保存与版本历史、Markdown → 纯文本的搜索摘要清洗。

**`rdoc/architecture/技术架构.md`**

在「HTML 正文提取：第三方依赖的破例记录」之后新增一节「**编辑器选型（xp07）**」，记录：
- 破例引入 Tiptap v3 + `@tiptap/markdown` + mermaid，**全部为纯 JS、无 native 编译产物**，符合 L101 的硬约束（需在 E00 用 `Get-ChildItem -Recurse -Filter *.node` 核实并记录结果）；
- 编辑器内核对比表（§5.1）与「为什么不用 Vditor」（体积 + CDN 资源本地化 + 无法与 Tiptap 共享渲染管线）；
- 「为什么手写 Solid 适配层而不用第三方 binding」（npm 上的 solid 绑定全是 v2 时代产物）；
- 「为什么正文存 Markdown 不存 HTML」（§6.1 四条理由，尤其是 FTS trigram 污染与 FR-53 可读性承诺）；
- E00 spike 的实测结论（CSP、体积、`file://` chunk 加载）。

**`rdoc/designs/联网检索能力设计.md`**：§8.2 提到「存为记事/随笔」走既有弹窗的描述需同步为「走编辑页签」（FR-63b 的联动改动）。

**`README.md`**：若「多语言（i18n）规范」或技术栈清单里列了依赖，需补 tiptap / mermaid；「验证口径」段建议把 `node tools/check-i18n-keys.mjs` 显式写进流程（当前它没挂在 npm scripts 里，容易漏跑）。
