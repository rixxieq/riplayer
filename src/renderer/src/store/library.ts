import { create } from 'zustand'
import type { Album, Artist, LibrarySnapshot, ScanProgress, Track } from '../../../shared/types'

interface LibraryState {
  ready: boolean
  root: string
  /** every track incl. hidden duplicates, by id */
  byId: Record<string, Track>
  /** visible tracks (duplicates removed) in library order */
  tracks: Track[]
  albums: Album[]
  albumById: Record<string, Album>
  artists: Artist[]
  artistById: Record<string, Artist>
  artistByName: Record<string, Artist>
  duplicates: number
  totalSize: number
  totalDuration: number
  error?: string
  progress: ScanProgress
  setSnapshot: (s: LibrarySnapshot) => void
  setProgress: (p: ScanProgress) => void
}

export const useLibrary = create<LibraryState>((set) => ({
  ready: false,
  root: '',
  byId: {},
  tracks: [],
  albums: [],
  albumById: {},
  artists: [],
  artistById: {},
  artistByName: {},
  duplicates: 0,
  totalSize: 0,
  totalDuration: 0,
  progress: { phase: 'idle', done: 0, total: 0 },
  setSnapshot: (s) => {
    const byId: Record<string, Track> = {}
    const visible: Track[] = []
    let dur = 0
    for (const t of s.tracks) {
      byId[t.id] = t
      if (!t.dupOf) {
        visible.push(t)
        dur += t.duration
      }
    }
    const artistByName: Record<string, Artist> = {}
    for (const a of s.artists) artistByName[a.name.toLowerCase()] = a
    set({
      ready: true,
      root: s.root,
      byId,
      tracks: visible,
      albums: s.albums,
      albumById: Object.fromEntries(s.albums.map((a) => [a.id, a])),
      artists: s.artists,
      artistById: Object.fromEntries(s.artists.map((a) => [a.id, a])),
      artistByName,
      duplicates: s.duplicates,
      totalSize: s.totalSize,
      totalDuration: dur,
      error: s.error
    })
  },
  setProgress: (p) => set({ progress: p })
}))

/** resolves ids to tracks, following duplicate links and skipping unknown ids */
export function resolveTracks(ids: string[]): Track[] {
  const { byId } = useLibrary.getState()
  const out: Track[] = []
  for (const id of ids) {
    let t = byId[id]
    if (t?.dupOf) t = byId[t.dupOf] ?? t
    if (t) out.push(t)
  }
  return out
}

export function getTrack(id: string | null | undefined): Track | undefined {
  if (!id) return undefined
  const { byId } = useLibrary.getState()
  const t = byId[id]
  return t?.dupOf ? byId[t.dupOf] ?? t : t
}
