import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  LibrarySnapshot,
  LyricsResult,
  PersistedState,
  PlayerCommand,
  PlayerStateMsg,
  ScanProgress,
  Settings,
  UpdateStatus,
  WindowState
} from '../shared/types'

function on<T>(channel: string, cb: (v: T) => void): () => void {
  const fn = (_e: IpcRendererEvent, v: T): void => cb(v)
  ipcRenderer.on(channel, fn)
  return () => ipcRenderer.removeListener(channel, fn)
}

const api = {
  getLibrary: (): Promise<LibrarySnapshot> => ipcRenderer.invoke('library:get'),
  getProgress: (): Promise<ScanProgress> => ipcRenderer.invoke('library:progress'),
  rescan: (force = false): Promise<void> => ipcRenderer.invoke('library:rescan', force),
  onLibrary: (cb: (s: LibrarySnapshot) => void) => on('library:updated', cb),
  onProgress: (cb: (p: ScanProgress) => void) => on('library:progress', cb),

  loadState: (): Promise<PersistedState> => ipcRenderer.invoke('state:load'),
  saveState: (s: PersistedState): void => ipcRenderer.send('state:save', s),
  syncSettings: (s: Settings): void => ipcRenderer.send('settings:sync', s),

  chooseFolder: (): Promise<string | null> => ipcRenderer.invoke('dialog:folder'),
  gpuActive: (): Promise<boolean> => ipcRenderer.invoke('app:gpuActive'),
  relaunch: (): void => ipcRenderer.send('app:relaunch'),
  getUpdate: (): Promise<UpdateStatus | undefined> => ipcRenderer.invoke('update:get'),
  checkUpdate: (): Promise<UpdateStatus | undefined> => ipcRenderer.invoke('update:check'),
  installUpdate: (): void => ipcRenderer.send('update:install'),
  onUpdate: (cb: (s: UpdateStatus) => void): (() => void) => {
    const h = (_e: unknown, s: UpdateStatus): void => cb(s)
    ipcRenderer.on('update:status', h)
    return () => ipcRenderer.removeListener('update:status', h)
  },
  showTrack: (id: string): Promise<void> => ipcRenderer.invoke('shell:showTrack', id),
  openLibrary: (): Promise<void> => ipcRenderer.invoke('shell:openLibrary'),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('shell:openExternal', url),
  getLyrics: (id: string, online: boolean): Promise<LyricsResult> => ipcRenderer.invoke('lyrics:get', id, online),

  minimize: (): void => ipcRenderer.send('win:minimize'),
  toggleMaximize: (): void => ipcRenderer.send('win:toggleMaximize'),
  close: (): void => ipcRenderer.send('win:close'),
  setMini: (on: boolean): void => ipcRenderer.send('win:mini', on),
  setFullscreen: (on: boolean): void => ipcRenderer.send('win:fullscreen', on),
  miniDragStart: (): void => ipcRenderer.send('mini:dragStart'),
  miniDragEnd: (): void => ipcRenderer.send('mini:dragEnd'),
  getWindowState: (): Promise<WindowState> => ipcRenderer.invoke('win:state'),
  onWindowState: (cb: (s: WindowState) => void) => on('win:state', cb),

  sendPlayerState: (s: PlayerStateMsg): void => ipcRenderer.send('player:state', s),
  onCommand: (cb: (c: PlayerCommand) => void) => on('player:command', cb)
}

export type RipApi = typeof api

contextBridge.exposeInMainWorld('rip', api)
