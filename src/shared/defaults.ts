import type { PersistedState, Settings } from './types'

/** empty = <Music>\riplayer, filled in by the main process (it knows the user's Music folder) */
export const DEFAULT_LIBRARY = ''

export const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]

export const defaultSettings = (): Settings => ({
  libraryPath: DEFAULT_LIBRARY,
  hideDuplicates: true,
  crossfade: 0,
  gapless: true,
  normalize: false,
  onlineLyrics: true,
  accentMode: 'auto',
  accentColor: '#8b5cf6',
  visualizer: true,
  reduceMotion: false,
  closeToTray: false,
  miniOnTop: true,
  gpu: true,
  miniGameMode: true,
  discordRpc: true,
  discordCovers: true,
  autoUpdate: true,
  outputDevice: 'default',
  resumePlayback: true,
  defaultSpeed: 1
})

export const defaultState = (): PersistedState => ({
  version: 1,
  settings: defaultSettings(),
  likes: [],
  playlists: [],
  stats: {},
  history: [],
  eq: { enabled: false, preamp: 0, gains: EQ_FREQS.map(() => 0), preset: 'flat' },
  volume: 0.8,
  muted: false,
  shuffle: false,
  repeat: 'off',
  speed: 1,
  queue: null,
  recentSearches: []
})
