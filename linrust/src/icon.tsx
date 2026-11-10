import { Dynamic } from 'solid-js/web'
import type { JSX } from 'solid-js'
import type { TabKind } from './preload/types'

import House from 'lucide-solid/icons/house'
import Calendar from 'lucide-solid/icons/calendar'
import ChevronLeft from 'lucide-solid/icons/chevron-left'
import ChevronRight from 'lucide-solid/icons/chevron-right'
import NotebookPen from 'lucide-solid/icons/notebook-pen'
import PenLine from 'lucide-solid/icons/pen-line'
import Search from 'lucide-solid/icons/search'
import Globe from 'lucide-solid/icons/globe'
import ExternalLink from 'lucide-solid/icons/external-link'
import Settings from 'lucide-solid/icons/settings'
import User from 'lucide-solid/icons/user'
import Palette from 'lucide-solid/icons/palette'
import Puzzle from 'lucide-solid/icons/puzzle'
import Info from 'lucide-solid/icons/info'
import MessageCircle from 'lucide-solid/icons/message-circle'
import Bot from 'lucide-solid/icons/bot'

import Pencil from 'lucide-solid/icons/pencil'
import Eye from 'lucide-solid/icons/eye'
import Trash from 'lucide-solid/icons/trash'
import Check from 'lucide-solid/icons/check'
import X from 'lucide-solid/icons/x'
import Plus from 'lucide-solid/icons/plus'
import RotateCcw from 'lucide-solid/icons/rotate-ccw'
import RotateCcwClock from 'lucide-solid/icons/rotate-ccw-clock'
import Paperclip from 'lucide-solid/icons/paperclip'
import Image from 'lucide-solid/icons/image'
import Folder from 'lucide-solid/icons/folder'
import Plug from 'lucide-solid/icons/plug'
import Lock from 'lucide-solid/icons/lock'
import LockOpen from 'lucide-solid/icons/lock-open'
import Camera from 'lucide-solid/icons/camera'
import Type from 'lucide-solid/icons/type'
import Save from 'lucide-solid/icons/save'
import LayoutGrid from 'lucide-solid/icons/layout-grid'

import TriangleAlert from 'lucide-solid/icons/triangle-alert'
import OctagonAlert from 'lucide-solid/icons/octagon-alert'
import CircleX from 'lucide-solid/icons/circle-x'
import CircleCheck from 'lucide-solid/icons/circle-check'
import CircleQuestionMark from 'lucide-solid/icons/circle-question-mark'
import Square from 'lucide-solid/icons/square'
import WifiOff from 'lucide-solid/icons/wifi-off'
import KeyRound from 'lucide-solid/icons/key-round'
import Hourglass from 'lucide-solid/icons/hourglass'
import Brain from 'lucide-solid/icons/brain'
import Power from 'lucide-solid/icons/power'

import Bold from 'lucide-solid/icons/bold'
import Italic from 'lucide-solid/icons/italic'
import Underline from 'lucide-solid/icons/underline'
import Strikethrough from 'lucide-solid/icons/strikethrough'
import Heading1 from 'lucide-solid/icons/heading-1'
import Heading2 from 'lucide-solid/icons/heading-2'
import Heading3 from 'lucide-solid/icons/heading-3'
import List from 'lucide-solid/icons/list'
import ListOrdered from 'lucide-solid/icons/list-ordered'
import ListTodo from 'lucide-solid/icons/list-todo'
import Quote from 'lucide-solid/icons/quote'
import Code from 'lucide-solid/icons/code'
import Minus from 'lucide-solid/icons/minus'
import Table from 'lucide-solid/icons/table'
import LinkIcon from 'lucide-solid/icons/link'
import Highlighter from 'lucide-solid/icons/highlighter'
import Columns3 from 'lucide-solid/icons/columns-3'
import Rows3 from 'lucide-solid/icons/rows-3'

export {
  House,
  Calendar,
  ChevronLeft,
  ChevronRight,
  NotebookPen,
  PenLine,
  Search,
  Globe,
  ExternalLink,
  Settings,
  Type,
  Save,
  Bot,
  User,
  Palette,
  Puzzle,
  Info,
  MessageCircle,
  Pencil,
  Eye,
  Trash,
  Check,
  X,
  Plus,
  RotateCcw,
  RotateCcwClock,
  Paperclip,
  Image,
  Folder,
  Plug,
  Lock,
  LockOpen,
  Camera,
  LayoutGrid,
  TriangleAlert,
  OctagonAlert,
  CircleX,
  CircleCheck,
  CircleQuestionMark,
  Square,
  WifiOff,
  KeyRound,
  Hourglass,
  Brain,
  Power,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  ListTodo,
  Quote,
  Code,
  Minus,
  Table,
  LinkIcon,
  Highlighter,
  Columns3,
  Rows3
}

const TAB_ICONS: Record<TabKind, typeof Calendar> = {
  home: House,
  schedule: Calendar,
  notes: NotebookPen,
  essays: PenLine,
  noteedit: NotebookPen,
  essayedit: PenLine,
  noteread: NotebookPen,
  essayread: PenLine,
  search: Search,
  webresult: Globe,
  dict: Type,
  web: Globe,
  settings: Settings,
  personal: User,
  prefs: Palette,
  models: Puzzle,
  about: Info,
  trash: Trash
}

export function TabIcon(props: { kind: TabKind }): JSX.Element {
  return <Dynamic component={TAB_ICONS[props.kind]} />
}
