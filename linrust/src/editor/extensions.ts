import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import Highlight from '@tiptap/extension-highlight'
import type { Extensions } from '@tiptap/core'
import { MermaidCodeBlock } from './MermaidCodeBlock'

export function buildExtensions(): Extensions {
  return [
    Markdown.configure({ markedOptions: { breaks: true } }),

    StarterKit.configure({ codeBlock: false }),
    MermaidCodeBlock,

    TableKit.configure({ table: { cellMinWidth: 120 } }),
    Image,
    TaskList,
    TaskItem.configure({ nested: true }),
    Highlight
  ]
}
