import type { MegalithApi } from './types'

declare global {
  interface Window {
    megalith: MegalithApi
  }
}
