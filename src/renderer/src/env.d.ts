/// <reference types="vite/client" />
import type { RipApi } from '../../preload'

declare global {
  const __APP_VERSION__: string
  interface Window {
    rip: RipApi
  }
}

export {}
