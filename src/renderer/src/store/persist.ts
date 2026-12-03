import { engine } from '../audio/engine'
import type { PersistedState } from '../../../shared/types'
import { usePlayer } from './player'
import { useUser } from './user'

let timer: number | null = null
let started = false

function collect(): PersistedState {
  const u = useUser.getState()
  const p = usePlayer.getState()
  return {
    version: 1,
    settings: u.settings,
    likes: Object.entries(u.likes)
      .sort((a, b) => a[1] - b[1])
      .map(([id]) => id),
    playlists: u.playlists,
    stats: u.stats,
    history: u.history,
    eq: u.eq,
    volume: p.volume,
    muted: p.muted,
    shuffle: p.shuffle,
    repeat: p.repeat,
    speed: p.speed,
    queue: p.queue.length
      ? { ids: p.queue, original: p.original, index: p.index, position: engine.currentTime, context: p.context }
      : null,
    recentSearches: u.recentSearches
  }
}

export function saveNow(): void {
  if (!started) return
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  window.rip.saveState(collect())
}

function schedule(): void {
  if (timer !== null) return
  timer = window.setTimeout(() => {
    timer = null
    window.rip.saveState(collect())
  }, 800)
}

export function startPersistence(): void {
  if (started) return
  started = true
  useUser.subscribe((s, prev) => {
    if (s.settings !== prev.settings) window.rip.syncSettings(s.settings)
    schedule()
  })
  usePlayer.subscribe((s, prev) => {
    if (
      s.queue !== prev.queue ||
      s.index !== prev.index ||
      s.volume !== prev.volume ||
      s.muted !== prev.muted ||
      s.shuffle !== prev.shuffle ||
      s.repeat !== prev.repeat ||
      s.speed !== prev.speed ||
      s.isPlaying !== prev.isPlaying
    )
      schedule()
  })
  // keep the playback position fresh
  window.setInterval(() => {
    if (usePlayer.getState().isPlaying) schedule()
  }, 5000)
  window.addEventListener('beforeunload', saveNow)
}
