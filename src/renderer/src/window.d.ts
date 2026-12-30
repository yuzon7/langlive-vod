import type { LangLiveApi } from '../../shared/ipc'

declare global {
  interface Window {
    langliveApi: LangLiveApi
  }
}

export {}
