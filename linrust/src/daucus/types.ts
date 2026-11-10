export type DaucusKind = 'info' | 'warn' | 'danger'

export interface DaucusAlertOptions {
  title: string
  message: string
  okText?: string
  kind?: DaucusKind
}

export interface DaucusConfirmOptions {
  title: string
  message: string
  okText?: string
  cancelText?: string
  kind?: DaucusKind
}

export interface DaucusField {
  name: string
  label: string
  value?: string
  placeholder?: string
  required?: boolean
  multiline?: boolean
  type?: 'text' | 'password'
  hint?: string
}

export interface DaucusFormOptions {
  title: string
  message?: string
  fields: DaucusField[]
  okText?: string
  cancelText?: string
  kind?: DaucusKind
}

export type DaucusFormResult = Record<string, string> | null

export type DaucusRequestKind = 'alert' | 'confirm' | 'form'

export interface DaucusRequest {
  id: number
  kind: DaucusRequestKind
  resolve: (v: unknown) => void
  alert?: DaucusAlertOptions
  confirm?: DaucusConfirmOptions
  form?: DaucusFormOptions
}

export type DaucusMessageKind = 'info' | 'success' | 'warn' | 'error'

export interface DaucusMessageItem {
  id: number
  text: string
  kind: DaucusMessageKind
  duration: number
}
