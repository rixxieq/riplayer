import { create } from 'zustand'
import { engine } from '../audio/engine'
import type { PersistedState, PlayContext, RepeatMode } from '../../../shared/types'
import { coverUrl, shuffleArray } from '../lib/format'
import { getTrack, useLibrary } from './library'
import { useUser } from './user'
import { useUi } from './ui'

export interface SleepTimer {
  mode: 'off' | 'time' | 'track'
  endsAt: number | null
  minutes?: number
}

interface PlayerState {
  queue: string[]
  original: string[] | null
  index: number
  context: PlayContext | null
  isPlaying: boolean
  duration: number
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: RepeatMode
  speed: number
  sleep: SleepTimer
  /** how many "play next" inserts happened since the current track started */
  nextInserts: number

  hydrate: (s: PersistedState) => void
  playTracks: (ids: string[], start?: number, context?: PlayContext | null, opts?: { shuffle?: boolean }) => void
  playNext: (ids: string[]) => void
  addToQueue: (ids: string[]) => void
  removeAt: (indexes: number[]) => void
  move: (from: number, to: number) => void
  jump: (i: number) => void
  clearUpcoming: () => void
  toggle: () => void
  play: () => void
  pause: () => void
  next: (auto?: boolean) => void
  prev: () => void
  seek: (t: number) => void
  seekBy: (d: number) => void
  setVolume: (v: number) => void
  toggleMute: () => void
  toggleShuffle: () => void
  cycleRepeat: () => void
  setSpeed: (r: number) => void
  setSleep: (s: SleepTimer) => void
}

let listened = 0
let counted = false
const lastError = { id: null as string | null, at: 0, streak: 0 }
let sleepTimer: number | null = null

export const usePlayer = create<PlayerState>((set, get) => {
  const current = (): string | null => get().queue[get().index] ?? null

  const updateMediaSession = (): void => {
    const t = getTrack(current())
    if (!('mediaSession' in navigator)) return
    if (!t) {
      navigator.mediaSession.metadata = null
      return
    }
    const art = coverUrl(t.coverId)
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title,
      artist: t.artist,
      album: t.album,
      artwork: art ? [{ src: art, sizes: '640x640', type: 'image/jpeg' }] : []
    })
  }

  const loadCurrent = (autoplay: boolean, startAt = 0): void => {
    const id = current()
    listened = 0
    counted = false
    set({ nextInserts: 0 })
    if (!id) {
      engine.stop()
      set({ isPlaying: false, duration: 0 })
      updateMediaSession()
      return
    }
    const t = getTrack(id)
    set({ duration: t?.duration ?? 0 })
    void engine.load(t?.id ?? id, { autoplay, startAt })
    updateMediaSession()
  }

  /** index of the track that follows the current one, or -1 */
  const nextIndex = (): number => {
    const { index, queue, repeat } = get()
    if (index + 1 < queue.length) return index + 1
    if (repeat === 'all' && queue.length) return 0
    return -1
  }

  return {
    queue: [],
    original: null,
    index: 0,
    context: null,
    isPlaying: false,
    duration: 0,
    volume: 0.8,
    muted: false,
    shuffle: false,
    repeat: 'off',
    speed: 1,
    sleep: { mode: 'off', endsAt: null },
    nextInserts: 0,

    hydrate: (s) => {
      set({ volume: s.volume, muted: s.muted, shuffle: s.shuffle, repeat: s.repeat, speed: s.speed })
      engine.setVolume(s.volume, s.muted)
      engine.setSpeed(s.speed)
      const q = s.queue
      if (q && s.settings.resumePlayback) {
        const { byId } = useLibrary.getState()
        const ids = q.ids.filter((id) => byId[id])
        if (!ids.length) return
        const curId = q.ids[q.index]
        const index = Math.max(0, ids.indexOf(curId))
        set({
          queue: ids,
          original: q.original ? q.original.filter((id) => byId[id]) : null,
          index,
          context: q.context
        })
        const startAt = ids[index] === curId ? q.position : 0
        loadCurrent(false, startAt)
      }
    },

    playTracks: (ids, start = 0, context = null, opts = {}) => {
      if (!ids.length) return
      const shuffle = opts.shuffle ?? get().shuffle
      if (shuffle) {
        // explicit "shuffle play" starts from a random track, a clicked track starts from itself
        const fi = opts.shuffle === undefined && start >= 0 && start < ids.length ? start : Math.floor(Math.random() * ids.length)
        const rest = shuffleArray(ids.filter((_, i) => i !== fi))
        set({ queue: [ids[fi], ...rest], original: [...ids], index: 0, context, shuffle: true })
      } else {
        set({ queue: [...ids], original: null, index: Math.max(0, Math.min(start, ids.length - 1)), context, shuffle: false })
      }
      loadCurrent(true)
    },

    playNext: (ids) => {
      const { queue, index, original, nextInserts } = get()
      if (!queue.length) return get().playTracks(ids, 0, null)
      const at = index + 1 + nextInserts
      const q = [...queue]
      q.splice(at, 0, ...ids)
      set({ queue: q, nextInserts: nextInserts + ids.length, original: original ? [...original, ...ids] : null })
    },

    addToQueue: (ids) => {
      const { queue, original } = get()
      if (!queue.length) return get().playTracks(ids, 0, null)
      set({ queue: [...queue, ...ids], original: original ? [...original, ...ids] : null })
    },

    removeAt: (indexes) => {
      const { queue, index } = get()
      const drop = new Set(indexes)
      const q = queue.filter((_, i) => !drop.has(i))
      const removedBefore = indexes.filter((i) => i < index).length
      const currentRemoved = drop.has(index)
      let ni = index - removedBefore
      if (ni >= q.length) ni = Math.max(0, q.length - 1)
      set({ queue: q, index: ni })
      if (currentRemoved) loadCurrent(get().isPlaying)
    },

    move: (from, to) => {
      const { queue, index } = get()
      if (from === to || from + 1 === to) return
      const q = [...queue]
      const [x] = q.splice(from, 1)
      const dest = to > from ? to - 1 : to
      q.splice(dest, 0, x)
      let ni = index
      if (from === index) ni = dest
      else {
        if (from < index && dest >= index) ni--
        else if (from > index && dest <= index) ni++
      }
      set({ queue: q, index: ni })
    },

    jump: (i) => {
      if (i < 0 || i >= get().queue.length) return
      set({ index: i })
      loadCurrent(true)
    },

    clearUpcoming: () => {
      const { queue, index } = get()
      set({ queue: queue.slice(0, index + 1), original: null, nextInserts: 0 })
    },

    toggle: () => (get().isPlaying ? get().pause() : get().play()),

    play: () => {
      if (!current()) {
        const all = useLibrary.getState().tracks.map((t) => t.id)
        if (all.length) get().playTracks(all, 0, { type: 'tracks', label: 'Все треки' }, { shuffle: true })
        return
      }
      if (!engine.currentId) loadCurrent(true)
      else void engine.play()
    },

    pause: () => engine.pause(),

    next: (auto = false) => {
      const s = get()
      if (!s.queue.length) return
      const cur = current()
      if (!auto && cur && !counted && engine.currentTime < 20) useUser.getState().recordSkip(cur)
      if (auto && s.repeat === 'one') {
        listened = 0
        counted = false
        engine.seek(0)
        void engine.play()
        return
      }
      if (auto && s.sleep.mode === 'track') {
        get().setSleep({ mode: 'off', endsAt: null })
        engine.stop()
        return
      }
      const ni = nextIndex()
      if (ni < 0) {
        // end of the queue: rewind to the first track and stop
        set({ index: 0 })
        loadCurrent(false)
        return
      }
      if (ni === 0 && s.shuffle && s.original) {
        set({ queue: shuffleArray(s.queue), index: 0 })
      } else set({ index: ni })
      loadCurrent(true)
    },

    prev: () => {
      const s = get()
      if (!s.queue.length) return
      if (engine.currentTime > 3 || (s.index === 0 && s.repeat !== 'all')) {
        engine.seek(0)
        return
      }
      const pi = s.index > 0 ? s.index - 1 : s.queue.length - 1
      set({ index: pi })
      loadCurrent(true)
    },

    seek: (t) => engine.seek(t),
    seekBy: (d) => engine.seek(engine.currentTime + d),

    setVolume: (v) => {
      const vol = Math.max(0, Math.min(1, v))
      set({ volume: vol, muted: vol === 0 ? get().muted : false })
      engine.setVolume(vol, vol === 0 ? get().muted : false)
    },

    toggleMute: () => {
      const muted = !get().muted
      set({ muted })
      engine.setVolume(get().volume, muted)
    },

    toggleShuffle: () => {
      const s = get()
      const cur = current()
      if (!s.shuffle) {
        if (s.queue.length > 1 && cur) {
          const rest = shuffleArray(s.queue.filter((_, i) => i !== s.index))
          set({ shuffle: true, original: [...s.queue], queue: [cur, ...rest], index: 0 })
        } else set({ shuffle: true })
      } else {
        if (s.original && cur) {
          const idx = s.original.indexOf(cur)
          set({ shuffle: false, queue: s.original, original: null, index: idx >= 0 ? idx : 0 })
        } else set({ shuffle: false, original: null })
      }
    },

    cycleRepeat: () => {
      const order: RepeatMode[] = ['off', 'all', 'one']
      set({ repeat: order[(order.indexOf(get().repeat) + 1) % 3] })
    },

    setSpeed: (r) => {
      set({ speed: r })
      engine.setSpeed(r)
    },

    setSleep: (sl) => {
      if (sleepTimer !== null) {
        clearTimeout(sleepTimer)
        sleepTimer = null
      }
      set({ sleep: sl })
      if (sl.mode === 'time' && sl.endsAt) {
        sleepTimer = window.setTimeout(() => {
          sleepTimer = null
          engine.pause(4)
          set({ sleep: { mode: 'off', endsAt: null } })
          useUi.getState().toast('Таймер сна: воспроизведение остановлено')
        }, Math.max(0, sl.endsAt - Date.now()))
      }
    }
  }
})

// ------------------------------------------------------------------ engine wiring

engine.handlers = {
  onEnded: () => usePlayer.getState().next(true),
  onNearEnd: () => {
    const s = usePlayer.getState()
    if (s.repeat === 'one' || s.sleep.mode === 'track') return
    const ni = s.index + 1 < s.queue.length ? s.index + 1 : s.repeat === 'all' ? 0 : -1
    if (ni < 0) return
    const id = s.queue[ni]
    const t = getTrack(id)
    usePlayer.setState({ index: ni, duration: t?.duration ?? 0, nextInserts: 0 })
    listened = 0
    counted = false
    engine.crossfadeTo(t?.id ?? id, engine.crossfade)
    const art = coverUrl(t?.coverId)
    if (t && 'mediaSession' in navigator)
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title,
        artist: t.artist,
        album: t.album,
        artwork: art ? [{ src: art, sizes: '640x640', type: 'image/jpeg' }] : []
      })
  },
  onWantPreload: () => {
    const s = usePlayer.getState()
    if (s.repeat === 'one') return
    const ni = s.index + 1 < s.queue.length ? s.index + 1 : s.repeat === 'all' && !s.shuffle ? 0 : -1
    if (ni < 0) return
    const t = getTrack(s.queue[ni])
    if (t) engine.preload(t.id)
  },
  onPlayState: (playing) => {
    usePlayer.setState({ isPlaying: playing })
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'
  },
  onDuration: (d) => usePlayer.setState({ duration: d }),
  onError: (id, msg) => {
    // the media element error and the rejected play() promise both report the same failure
    const now = Date.now()
    if (id === lastError.id && now - lastError.at < 3000) return
    lastError.streak = now - lastError.at < 5000 ? lastError.streak + 1 : 1
    lastError.id = id
    lastError.at = now
    const t = getTrack(id)
    useUi.getState().toast(`Не удалось воспроизвести «${t?.title ?? 'трек'}» (${msg})`, 'error')
    const s = usePlayer.getState()
    // skip forward, but don't spin through the whole queue if nothing can play
    if (s.queue.length > 1 && lastError.streak < 5) window.setTimeout(() => usePlayer.getState().next(false), 800)
  },
  onTick: (time, dt) => {
    const s = usePlayer.getState()
    const id = s.queue[s.index]
    if (!id || counted) return
    listened += Math.min(dt, 1) * s.speed
    const d = s.duration || engine.duration
    if (listened >= Math.min(30, Math.max(5, d * 0.5)) || (d > 0 && time >= d - 1)) {
      counted = true
      const t = getTrack(id)
      useUser.getState().recordPlay(t?.id ?? id)
    }
  }
}

// ------------------------------------------------------------------ OS integration

if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession
  const p = (): PlayerState => usePlayer.getState()
  ms.setActionHandler('play', () => p().play())
  ms.setActionHandler('pause', () => p().pause())
  ms.setActionHandler('stop', () => p().pause())
  ms.setActionHandler('previoustrack', () => p().prev())
  ms.setActionHandler('nexttrack', () => p().next())
  ms.setActionHandler('seekto', (e) => e.seekTime !== undefined && p().seek(e.seekTime))
  ms.setActionHandler('seekbackward', (e) => p().seekBy(-(e.seekOffset ?? 10)))
  ms.setActionHandler('seekforward', (e) => p().seekBy(e.seekOffset ?? 10))
}

window.rip.onCommand((cmd) => {
  const p = usePlayer.getState()
  if (cmd === 'toggle') p.toggle()
  else if (cmd === 'next') p.next()
  else if (cmd === 'prev') p.prev()
  else if (cmd === 'play') p.play()
  else if (cmd === 'pause') p.pause()
})

let lastSent = ''
const sendState = (): void => {
  const s = usePlayer.getState()
  const t = getTrack(s.queue[s.index])
  const d = s.duration || engine.duration
  const msg = {
    playing: s.isPlaying,
    hasTrack: !!t,
    title: t?.title ?? '',
    artist: t?.artist ?? '',
    progress: d ? engine.currentTime / d : 0,
    trackId: t?.id ?? '',
    album: t?.album ?? '',
    albumArtist: t?.albumArtist ?? '',
    position: Math.round(engine.currentTime),
    duration: Math.round(d || t?.duration || 0),
    speed: s.speed
  }
  const key = JSON.stringify(msg)
  if (key !== lastSent) {
    lastSent = key
    window.rip.sendPlayerState(msg)
  }
  if ('mediaSession' in navigator && t && d > 0) {
    try {
      navigator.mediaSession.setPositionState({ duration: d, position: Math.min(engine.currentTime, d), playbackRate: s.speed })
    } catch {
      /* ignore */
    }
  }
}
window.setInterval(sendState, 1000)
usePlayer.subscribe((s, prev) => {
  if (s.isPlaying !== prev.isPlaying || s.index !== prev.index || s.queue !== prev.queue) sendState()
})
