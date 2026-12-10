export type AlbumType = 'album' | 'ep' | 'single'

export interface Track {
  id: string
  path: string
  /** path relative to the library root */
  rel: string
  title: string
  /** raw artist string, as shown */
  artist: string
  /** individual artist names (incl. featured ones from the title) */
  artists: string[]
  album: string
  albumId: string
  albumArtist: string
  artistId: string
  trackNo: number | null
  discNo: number | null
  year: number | null
  genre: string | null
  duration: number
  codec: string
  container: string
  lossless: boolean
  bitrate: number
  sampleRate: number
  bitsPerSample: number | null
  channels: number
  size: number
  mtime: number
  addedAt: number
  coverId: string | null
  color: string | null
  hasLyrics: boolean
  /** id of the better-quality copy when this file is a duplicate */
  dupOf?: string
}

export interface Album {
  id: string
  title: string
  artist: string
  artistId: string
  year: number | null
  /** sort key YYYYMMDD; month/day are 00 when only the year is known */
  released: number
  type: AlbumType
  trackIds: string[]
  duration: number
  coverId: string | null
  color: string | null
  lossless: boolean
  /** short quality label like "FLAC 24/48" or "MP3 320" */
  quality: string
  addedAt: number
  discs: number
}

export interface Artist {
  id: string
  name: string
  albumIds: string[]
  trackIds: string[]
  /** tracks of other artists' releases this artist appears on */
  featuredTrackIds: string[]
  coverId: string | null
  color: string | null
  duration: number
}

export interface LibrarySnapshot {
  root: string
  tracks: Track[]
  albums: Album[]
  artists: Artist[]
  scannedAt: number
  duplicates: number
  totalSize: number
  error?: string
}

export interface ScanProgress {
  phase: 'idle' | 'listing' | 'parsing' | 'building'
  done: number
  total: number
  current?: string
}

export interface LyricsResult {
  synced: string | null
  plain: string | null
  source: 'file' | 'tags' | 'lrclib' | 'none'
}

export type RepeatMode = 'off' | 'all' | 'one'

export interface Settings {
  libraryPath: string
  hideDuplicates: boolean
  crossfade: number
  gapless: boolean
  normalize: boolean
  onlineLyrics: boolean
  accentMode: 'auto' | 'fixed'
  accentColor: string
  visualizer: boolean
  reduceMotion: boolean
  closeToTray: boolean
  miniOnTop: boolean
  outputDevice: string
  resumePlayback: boolean
  defaultSpeed: number
  /** GPU rendering; off = software rendering, applied on next launch */
  gpu: boolean
  /** mini player redraws as rarely as possible (instant lyric switch, progress every few seconds) */
  miniGameMode: boolean
  /** Discord Rich Presence */
  discordRpc: boolean
  /** look up album covers online (Deezer, then iTunes) for the Discord status */
  discordCovers: boolean
  /** check GitHub Releases for updates and install them */
  autoUpdate: boolean
}

export interface UpdateStatus {
  state: 'unsupported' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error'
  /** running version */
  current: string
  /** portable exe: can only point to the release page */
  portable: boolean
  version?: string
  percent?: number
  url?: string
  error?: string
  checkedAt?: number
}

export interface Playlist {
  id: string
  name: string
  trackIds: string[]
  createdAt: number
  updatedAt: number
}

export interface EqState {
  enabled: boolean
  preamp: number
  gains: number[]
  preset: string
}

export interface TrackStat {
  plays: number
  last: number
  skips?: number
}

export interface SavedQueue {
  ids: string[]
  original: string[] | null
  index: number
  position: number
  context: PlayContext | null
}

export interface PlayContext {
  type: 'album' | 'artist' | 'playlist' | 'liked' | 'tracks' | 'search' | 'history' | 'mix' | 'other'
  id?: string
  label: string
}

export interface PersistedState {
  version: number
  settings: Settings
  likes: string[]
  playlists: Playlist[]
  stats: Record<string, TrackStat>
  history: { id: string; at: number }[]
  eq: EqState
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: RepeatMode
  speed: number
  queue: SavedQueue | null
  recentSearches: string[]
}

export interface PlayerStateMsg {
  playing: boolean
  hasTrack: boolean
  title: string
  artist: string
  progress: number
  trackId: string
  album: string
  albumArtist: string
  /** seconds */
  position: number
  duration: number
  speed: number
}

export type PlayerCommand = 'toggle' | 'next' | 'prev' | 'play' | 'pause'

export interface WindowState {
  maximized: boolean
  mini: boolean
  fullscreen: boolean
}
