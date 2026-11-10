import { Show, createMemo, type JSX, type Accessor } from 'solid-js'
import type { Editor } from '@tiptap/core'
import { daucusForm } from '../daucus/store'
import { t } from '../i18n'
import {
  Bold, Italic, Underline, Strikethrough,
  Heading1, Heading2, Heading3,
  List, ListOrdered, ListTodo,
  Quote, Code, Minus, Table, LinkIcon, Highlighter,
  Columns3, Rows3, Trash, X
} from '../icon'

interface TBProps {
  on: Accessor<boolean>
  label: string
  run: () => void
  children: JSX.Element
}

function TB(props: TBProps): JSX.Element {
  return (
    <button
      type="button"
      class={props.on() ? 'tb on' : 'tb'}
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.on()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={props.run}
    >
      {props.children}
    </button>
  )
}

const never: Accessor<boolean> = () => false

export default function Toolbar(props: { ed: Accessor<Editor | null>; rev: Accessor<number> }) {
  const active = (name: string, attrs?: Record<string, unknown>): Accessor<boolean> =>
    createMemo(() => {
      props.rev()
      return props.ed()?.isActive(name, attrs) ?? false
    })

  async function onLink(): Promise<void> {
    const ed = props.ed()
    if (!ed) return
    const cur = (ed.getAttributes('link').href as string | undefined) ?? ''
    const r = await daucusForm({
      title: t('editor.link.title'),
      fields: [{ name: 'href', label: t('editor.link.label'), value: cur, placeholder: 'https://', required: true }],
      okText: t('common.save'),
      cancelText: t('daucus.cancel')
    })
    if (!r) return
    const href = (r.href ?? '').trim()
    if (!href) return
    ed.chain().focus().extendMarkRange('link').setLink({ href }).run()
  }

  const isLink = active('link')

  const aBold = active('bold')
  const aItalic = active('italic')
  const aUnderline = active('underline')
  const aStrike = active('strike')
  const aHighlight = active('highlight')
  const aH1 = active('heading', { level: 1 })
  const aH2 = active('heading', { level: 2 })
  const aH3 = active('heading', { level: 3 })
  const aBullet = active('bulletList')
  const aOrdered = active('orderedList')
  const aTask = active('taskList')
  const aQuote = active('blockquote')
  const aCode = active('codeBlock')
  const aTable = active('table')

  return (
    <div class="editor-toolbar">
      <TB on={aBold} label={t('editor.tb.bold')} run={() => void props.ed()?.chain().focus().toggleBold().run()}>
        <Bold />
      </TB>
      <TB on={aItalic} label={t('editor.tb.italic')} run={() => void props.ed()?.chain().focus().toggleItalic().run()}>
        <Italic />
      </TB>
      <TB on={aUnderline} label={t('editor.tb.underline')} run={() => void props.ed()?.chain().focus().toggleUnderline().run()}>
        <Underline />
      </TB>
      <TB on={aStrike} label={t('editor.tb.strike')} run={() => void props.ed()?.chain().focus().toggleStrike().run()}>
        <Strikethrough />
      </TB>
      <TB on={aHighlight} label={t('editor.tb.highlight')} run={() => void props.ed()?.chain().focus().toggleHighlight().run()}>
        <Highlighter />
      </TB>

      <span class="tb-sep" />

      <TB on={aH1} label={t('editor.tb.h1')} run={() => void props.ed()?.chain().focus().toggleHeading({ level: 1 }).run()}>
        <Heading1 />
      </TB>
      <TB on={aH2} label={t('editor.tb.h2')} run={() => void props.ed()?.chain().focus().toggleHeading({ level: 2 }).run()}>
        <Heading2 />
      </TB>
      <TB on={aH3} label={t('editor.tb.h3')} run={() => void props.ed()?.chain().focus().toggleHeading({ level: 3 }).run()}>
        <Heading3 />
      </TB>

      <span class="tb-sep" />

      <TB on={aBullet} label={t('editor.tb.bullet')} run={() => void props.ed()?.chain().focus().toggleBulletList().run()}>
        <List />
      </TB>
      <TB on={aOrdered} label={t('editor.tb.ordered')} run={() => void props.ed()?.chain().focus().toggleOrderedList().run()}>
        <ListOrdered />
      </TB>
      <TB on={aTask} label={t('editor.tb.task')} run={() => void props.ed()?.chain().focus().toggleTaskList().run()}>
        <ListTodo />
      </TB>

      <span class="tb-sep" />

      <TB on={aQuote} label={t('editor.tb.quote')} run={() => void props.ed()?.chain().focus().toggleBlockquote().run()}>
        <Quote />
      </TB>
      <TB on={aCode} label={t('editor.tb.code')} run={() => void props.ed()?.chain().focus().toggleCodeBlock().run()}>
        <Code />
      </TB>
      <TB on={never} label={t('editor.tb.hr')} run={() => void props.ed()?.chain().focus().setHorizontalRule().run()}>
        <Minus />
      </TB>
      <TB on={never} label={t('editor.tb.table')} run={() => void props.ed()?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
        <Table />
      </TB>
      <TB
        on={isLink}
        label={isLink() ? t('editor.tb.unlink') : t('editor.tb.link')}
        run={() => {
          if (isLink()) void props.ed()?.chain().focus().unsetLink().run()
          else void onLink()
        }}
      >
        <LinkIcon />
      </TB>

      <Show when={aTable()}>
        <span class="tb-sep" />
        <TB on={never} label={t('editor.tb.addRow')} run={() => void props.ed()?.chain().focus().addRowAfter().run()}>
          <Rows3 />
        </TB>
        <TB on={never} label={t('editor.tb.addCol')} run={() => void props.ed()?.chain().focus().addColumnAfter().run()}>
          <Columns3 />
        </TB>
        <TB on={never} label={t('editor.tb.delRow')} run={() => void props.ed()?.chain().focus().deleteRow().run()}>
          <X />
        </TB>
        <TB on={never} label={t('editor.tb.delCol')} run={() => void props.ed()?.chain().focus().deleteColumn().run()}>
          <Minus />
        </TB>
        <TB on={never} label={t('editor.tb.delTable')} run={() => void props.ed()?.chain().focus().deleteTable().run()}>
          <Trash />
        </TB>
      </Show>
    </div>
  )
}
