import { create } from 'zustand'
import type { ReactNode } from 'react'

export type RouteName =
  | 'home'
  | 'search'
  | 'artists'
  | 'artist'
  | 'albums'
  | 'album'
  | 'tracks'
  | 'liked'
  | 'playlist'
  | 'history'
  | 'settings'

export interface Route {
  name: RouteName
  id?: string
}

export interface MenuItem {
  label?: string
  icon?: ReactNode
  hint?: string
  onClick?: () => void
  submenu?: MenuItem[]
  danger?: boolean
  disabled?: boolean
  separator?: boolean
}

export interface Toast {
  id: number
  text: string
  kind?: 'info' | 'error' | 'success'
}

export type Modal =
  | { type: 'prompt'; title: string; label?: string; value: string; confirm: string; onSubmit: (v: string) => void }
  | { type: 'confirm'; title: string; text: string; confirm: string; danger?: boolean; onConfirm: () => void }
  | { type: 'trackInfo'; trackId: string }
  | { type: 'shortcuts' }
  | null

interface UiState {
  route: Route
  back: Route[]
  forward: Route[]
  scrollMemo: Record<string, number>
  panel: 'queue' | 'lyrics' | null
  nowPlaying: boolean
  eqOpen: boolean
  menu: { x: number; y: number; items: MenuItem[] } | null
  toasts: Toast[]
  modal: Modal
  query: string
  mini: boolean
  maximized: boolean
  fullscreen: boolean
  navigate: (r: Route) => void
  goBack: () => void
  goForward: () => void
  setPanel: (p: UiState['panel']) => void
  togglePanel: (p: 'queue' | 'lyrics') => void
  setNowPlaying: (v: boolean) => void
  setEqOpen: (v: boolean) => void
  openMenu: (x: number, y: number, items: MenuItem[]) => void
  closeMenu: () => void
  toast: (text: string, kind?: Toast['kind']) => void
  dismissToast: (id: number) => void
  setModal: (m: Modal) => void
  setQuery: (q: string) => void
  setWin: (p: { mini?: boolean; maximized?: boolean; fullscreen?: boolean }) => void
}

const routeKey = (r: Route): string => `${r.name}:${r.id ?? ''}`
let toastId = 0

export const useUi = create<UiState>((set, get) => ({
  route: { name: 'home' },
  back: [],
  forward: [],
  scrollMemo: {},
  panel: null,
  nowPlaying: false,
  eqOpen: false,
  menu: null,
  toasts: [],
  modal: null,
  query: '',
  mini: false,
  maximized: false,
  fullscreen: false,
  navigate: (r) => {
    const cur = get().route
    if (routeKey(cur) === routeKey(r)) return
    set({ route: r, back: [...get().back, cur].slice(-50), forward: [], nowPlaying: false, menu: null })
  },
  goBack: () => {
    const back = [...get().back]
    const prev = back.pop()
    if (!prev) return
    set({ route: prev, back, forward: [get().route, ...get().forward], nowPlaying: false })
  },
  goForward: () => {
    const [next, ...rest] = get().forward
    if (!next) return
    set({ route: next, back: [...get().back, get().route], forward: rest, nowPlaying: false })
  },
  setPanel: (p) => set({ panel: p }),
  togglePanel: (p) => set({ panel: get().panel === p ? null : p }),
  setNowPlaying: (v) => {
    // fullscreen belongs to the big player: closing it gives the taskbar back
    if (!v && get().fullscreen) window.rip.setFullscreen(false)
    set({ nowPlaying: v })
  },
  setEqOpen: (v) => set({ eqOpen: v }),
  openMenu: (x, y, items) => set({ menu: { x, y, items } }),
  closeMenu: () => set({ menu: null }),
  toast: (text, kind = 'info') => {
    const id = ++toastId
    set({ toasts: [...get().toasts.slice(-3), { id, text, kind }] })
    window.setTimeout(() => get().dismissToast(id), 3200)
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  setModal: (m) => set({ modal: m }),
  setQuery: (q) => set({ query: q }),
  setWin: (p) => set(p)
}))

export const routeKeyOf = routeKey
