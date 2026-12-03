import { create } from 'zustand'
import { defaultState } from '../../../shared/defaults'
import type { EqState, PersistedState, Playlist, Settings, TrackStat } from '../../../shared/types'
import { uid } from '../lib/format'

interface UserState {
  hydrated: boolean
  settings: Settings
  likes: Record<string, number>
  playlists: Playlist[]
  stats: Record<string, TrackStat>
  history: { id: string; at: number }[]
  eq: EqState
  recentSearches: string[]
  hydrate: (s: PersistedState) => void
  setSettings: (p: Partial<Settings>) => void
  toggleLike: (id: string) => boolean
  setLiked: (ids: string[], liked: boolean) => void
  createPlaylist: (name: string, trackIds?: string[]) => Playlist
  renamePlaylist: (id: string, name: string) => void
  deletePlaylist: (id: string) => void
  addToPlaylist: (id: string, trackIds: string[]) => number
  removeFromPlaylist: (id: string, indexes: number[]) => void
  movePlaylistTrack: (id: string, from: number, to: number) => void
  recordPlay: (id: string) => void
  recordSkip: (id: string) => void
  clearHistory: () => void
  setEq: (p: Partial<EqState>) => void
  addRecentSearch: (q: string) => void
  clearRecentSearches: () => void
}

const d = defaultState()

export const useUser = create<UserState>((set, get) => ({
  hydrated: false,
  settings: d.settings,
  likes: {},
  playlists: [],
  stats: {},
  history: [],
  eq: d.eq,
  recentSearches: [],
  hydrate: (s) =>
    set({
      hydrated: true,
      settings: s.settings,
      likes: Object.fromEntries(s.likes.map((id, i) => [id, i])),
      playlists: s.playlists,
      stats: s.stats,
      history: s.history,
      eq: s.eq,
      recentSearches: s.recentSearches ?? []
    }),
  setSettings: (p) => set({ settings: { ...get().settings, ...p } }),
  toggleLike: (id) => {
    const likes = { ...get().likes }
    let liked: boolean
    if (id in likes) {
      delete likes[id]
      liked = false
    } else {
      likes[id] = Date.now()
      liked = true
    }
    set({ likes })
    return liked
  },
  setLiked: (ids, liked) => {
    const likes = { ...get().likes }
    const now = Date.now()
    ids.forEach((id, i) => {
      if (liked) likes[id] ??= now + i
      else delete likes[id]
    })
    set({ likes })
  },
  createPlaylist: (name, trackIds = []) => {
    const p: Playlist = { id: 'pl' + uid(), name, trackIds: [...trackIds], createdAt: Date.now(), updatedAt: Date.now() }
    set({ playlists: [...get().playlists, p] })
    return p
  },
  renamePlaylist: (id, name) =>
    set({ playlists: get().playlists.map((p) => (p.id === id ? { ...p, name, updatedAt: Date.now() } : p)) }),
  deletePlaylist: (id) => set({ playlists: get().playlists.filter((p) => p.id !== id) }),
  addToPlaylist: (id, trackIds) => {
    let added = 0
    set({
      playlists: get().playlists.map((p) => {
        if (p.id !== id) return p
        const have = new Set(p.trackIds)
        const add = trackIds.filter((t) => !have.has(t))
        added = add.length
        return { ...p, trackIds: [...p.trackIds, ...add], updatedAt: Date.now() }
      })
    })
    return added
  },
  removeFromPlaylist: (id, indexes) => {
    const drop = new Set(indexes)
    set({
      playlists: get().playlists.map((p) =>
        p.id === id ? { ...p, trackIds: p.trackIds.filter((_, i) => !drop.has(i)), updatedAt: Date.now() } : p
      )
    })
  },
  movePlaylistTrack: (id, from, to) =>
    set({
      playlists: get().playlists.map((p) => {
        if (p.id !== id) return p
        const ids = [...p.trackIds]
        const [x] = ids.splice(from, 1)
        ids.splice(to > from ? to - 1 : to, 0, x)
        return { ...p, trackIds: ids, updatedAt: Date.now() }
      })
    }),
  recordPlay: (id) => {
    const now = Date.now()
    const prev = get().stats[id]
    const stats = { ...get().stats, [id]: { plays: (prev?.plays ?? 0) + 1, last: now, skips: prev?.skips ?? 0 } }
    const history = [{ id, at: now }, ...get().history].slice(0, 1000)
    set({ stats, history })
  },
  recordSkip: (id) => {
    const prev = get().stats[id]
    set({ stats: { ...get().stats, [id]: { plays: prev?.plays ?? 0, last: prev?.last ?? 0, skips: (prev?.skips ?? 0) + 1 } } })
  },
  clearHistory: () => set({ history: [] }),
  setEq: (p) => set({ eq: { ...get().eq, ...p } }),
  addRecentSearch: (q) => {
    const v = q.trim()
    if (v.length < 2) return
    set({ recentSearches: [v, ...get().recentSearches.filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 8) })
  },
  clearRecentSearches: () => set({ recentSearches: [] })
}))

export const isLiked = (id: string): boolean => id in useUser.getState().likes
