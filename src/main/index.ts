import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  protocol,
  screen,
  session,
  shell,
  Tray
} from 'electron'
import { createReadStream, promises as fsp, existsSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import iconPath from '../../resources/icon.png?asset'
import thumbPlay from '../../resources/thumb-play.png?asset'
import thumbPause from '../../resources/thumb-pause.png?asset'
import thumbNext from '../../resources/thumb-next.png?asset'
import thumbPrev from '../../resources/thumb-prev.png?asset'
import { Library } from './library'
import { getLyrics } from './lyrics'
import { DiscordPresence } from './discord'
import { Updater } from './updater'
import { flushState, loadBounds, loadStateSync, saveBounds, saveState } from './state'
import type { PersistedState, PlayerCommand, PlayerStateMsg, Settings, WindowState } from '../shared/types'

app.setAppUserModelId('com.rixxieq.riplayer')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
// Software rendering keeps the player off the GPU entirely, so it can't make a game stutter
// while the mini player sits on top of it. Has to be decided before the app is ready.
if (loadStateSync().settings.gpu === false) app.disableHardwareAcceleration()

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'rip',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, bypassCSP: true }
  }
])

if (!app.requestSingleInstanceLock()) {
  app.quit()
}

let win: BrowserWindow | null = null
let tray: Tray | null = null
let library: Library
let settings: Settings
let quitting = false
let mini = false
let normalBounds: Electron.Rectangle | null = null
let discord: DiscordPresence | null = null
let updater: Updater | null = null
let lastPlayer: PlayerStateMsg = {
  playing: false,
  hasTrack: false,
  title: '',
  artist: '',
  progress: 0,
  trackId: '',
  album: '',
  albumArtist: '',
  position: 0,
  duration: 0,
  speed: 1
}

const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
  '.jpg': 'image/jpeg'
}

/**
 * Chromium's FFmpeg refuses to open FLAC files whose PICTURE block has an empty or unknown MIME type
 * ("DEMUXER_ERROR_COULD_NOT_OPEN"). The player never needs embedded pictures from the audio stream
 * (covers are extracted separately), so PICTURE block headers are rewritten to PADDING on the fly.
 * Block sizes stay the same, so byte offsets and Range requests are unaffected.
 */
const flacPatchCache = new Map<string, { key: string; offsets: number[] }>()

async function flacPictureHeaders(file: string, size: number, mtime: number): Promise<number[]> {
  const key = `${size}:${mtime}`
  const hit = flacPatchCache.get(file)
  if (hit?.key === key) return hit.offsets
  const offsets: number[] = []
  const fh = await fsp.open(file, 'r')
  try {
    const head = Buffer.alloc(4)
    await fh.read(head, 0, 4, 0)
    if (head.toString('latin1') === 'fLaC') {
      let o = 4
      for (let i = 0; i < 64 && o + 4 <= size; i++) {
        await fh.read(head, 0, 4, o)
        const type = head[0] & 0x7f
        if (type === 6) offsets.push(o)
        o += 4 + head.readUIntBE(1, 3)
        if (head[0] & 0x80) break
      }
    }
  } finally {
    await fh.close()
  }
  flacPatchCache.set(file, { key, offsets })
  return offsets
}

function patchStream(file: string, start: number, end: number, offsets: number[]): ReadableStream {
  const src = createReadStream(file, { start, end })
  if (!offsets.some((o) => o >= start && o <= end)) return Readable.toWeb(src) as ReadableStream
  let pos = start
  const patched = src.map((chunk: Buffer) => {
    for (const o of offsets) {
      if (o >= pos && o < pos + chunk.length) {
        const i = o - pos
        chunk[i] = (chunk[i] & 0x80) | 1 // keep "last block" flag, type -> PADDING
      }
    }
    pos += chunk.length
    return chunk
  })
  return Readable.toWeb(patched) as ReadableStream
}

async function serveFile(file: string, req: Request, extra: Record<string, string> = {}): Promise<Response> {
  let size: number
  let mtime: number
  try {
    const st = await fsp.stat(file)
    size = st.size
    mtime = st.mtimeMs
  } catch {
    return new Response('not found', { status: 404 })
  }
  const offsets = path.extname(file).toLowerCase() === '.flac' ? await flacPictureHeaders(file, size, mtime).catch(() => []) : []
  const headers: Record<string, string> = {
    'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    ...extra
  }
  const range = req.headers.get('range')
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range)
    let start = 0
    let end = size - 1
    if (m) {
      if (m[1]) {
        start = parseInt(m[1], 10)
        if (m[2]) end = Math.min(parseInt(m[2], 10), size - 1)
      } else if (m[2]) {
        start = Math.max(0, size - parseInt(m[2], 10))
      }
    }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
    }
    const stream = patchStream(file, start, end, offsets)
    return new Response(stream, {
      status: 206,
      headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) }
    })
  }
  const stream = patchStream(file, 0, size - 1, offsets)
  return new Response(stream, { status: 200, headers: { ...headers, 'Content-Length': String(size) } })
}

function registerProtocol(): void {
  protocol.handle('rip', async (req) => {
    const url = new URL(req.url)
    const id = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
    if (url.hostname === 'audio') {
      const t = library.track(id)
      if (!t) return new Response('unknown track', { status: 404 })
      return serveFile(t.path, req)
    }
    if (url.hostname === 'cover') {
      if (!/^[a-z0-9]+(?:_s)?$/i.test(id)) return new Response('bad id', { status: 400 })
      return serveFile(path.join(library.coversDir, `${id}.jpg`), req, { 'Cache-Control': 'max-age=31536000, immutable' })
    }
    return new Response('not found', { status: 404 })
  })
}

function send(channel: string, ...args: unknown[]): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
}

function command(cmd: PlayerCommand): void {
  send('player:command', cmd)
}

function updateThumbar(): void {
  if (!win || process.platform !== 'win32') return
  if (!lastPlayer.hasTrack) {
    win.setThumbarButtons([])
    return
  }
  win.setThumbarButtons([
    { tooltip: 'Предыдущий', icon: nativeImage.createFromPath(thumbPrev), click: () => command('prev') },
    {
      tooltip: lastPlayer.playing ? 'Пауза' : 'Воспроизвести',
      icon: nativeImage.createFromPath(lastPlayer.playing ? thumbPause : thumbPlay),
      click: () => command('toggle')
    },
    { tooltip: 'Следующий', icon: nativeImage.createFromPath(thumbNext), click: () => command('next') }
  ])
}

function updateTray(): void {
  if (!tray) return
  const label = lastPlayer.hasTrack ? `${lastPlayer.title} — ${lastPlayer.artist}` : 'riplayer'
  tray.setToolTip(label.length > 120 ? label.slice(0, 117) + '…' : label)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label, enabled: false },
      { type: 'separator' },
      { label: lastPlayer.playing ? 'Пауза' : 'Воспроизвести', click: () => command('toggle') },
      { label: 'Следующий трек', click: () => command('next') },
      { label: 'Предыдущий трек', click: () => command('prev') },
      { type: 'separator' },
      { label: 'Показать riplayer', click: showWindow },
      {
        label: 'Выход',
        click: () => {
          quitting = true
          app.quit()
        }
      }
    ])
  )
}

function ensureTray(): void {
  if (tray) return
  tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 }))
  tray.on('click', showWindow)
  updateTray()
}

function showWindow(): void {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createWindow(): void {
  const b = loadBounds()
  // make sure the saved position is still on a connected display
  let pos: { x?: number; y?: number } = {}
  if (b.x !== undefined && b.y !== undefined) {
    const visible = screen.getAllDisplays().some((d) => {
      const a = d.workArea
      return b.x! + 100 > a.x && b.x! < a.x + a.width - 100 && b.y! >= a.y - 10 && b.y! < a.y + a.height - 100
    })
    if (visible) pos = { x: b.x, y: b.y }
  }
  win = new BrowserWindow({
    width: b.width,
    height: b.height,
    ...pos,
    minWidth: 980,
    minHeight: 640,
    frame: false,
    show: false,
    backgroundColor: '#09090d',
    icon: iconPath,
    title: 'riplayer',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      backgroundThrottling: false,
      spellcheck: false
    }
  })
  if (b.maximized) win.maximize()

  win.once('ready-to-show', () => win?.show())
  const sendWinState = (): void => send('win:state', winState())
  win.on('enter-full-screen', sendWinState)
  win.on('leave-full-screen', sendWinState)
  win.on('maximize', sendWinState)
  win.on('unmaximize', sendWinState)

  const persistBounds = (): void => {
    if (!win) return
    const prev = loadBounds()
    if (mini) saveBounds({ ...prev, mini: win.getBounds() })
    else saveBounds({ ...win.getNormalBounds(), maximized: win.isMaximized(), mini: prev.mini })
  }
  win.on('resized', persistBounds)
  win.on('moved', persistBounds)

  win.on('close', (e) => {
    persistBounds()
    if (!quitting && settings.closeToTray) {
      e.preventDefault()
      ensureTray()
      win?.hide()
    }
  })
  win.on('closed', () => {
    win = null
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('http://localhost') && !url.startsWith('file://')) e.preventDefault()
  })

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

let miniDrag: { timer: NodeJS.Timeout; from: Electron.Point; bounds: Electron.Rectangle; moved: boolean } | null = null

function startMiniDrag(): void {
  stopMiniDrag()
  if (!win || !mini) return
  const from = screen.getCursorScreenPoint()
  const bounds = win.getBounds()
  const d = {
    from,
    bounds,
    moved: false,
    timer: setInterval(() => {
      if (!win || win.isDestroyed() || !mini) return stopMiniDrag()
      const p = screen.getCursorScreenPoint()
      const dx = p.x - from.x
      const dy = p.y - from.y
      if (!d.moved && Math.abs(dx) + Math.abs(dy) < 4) return
      d.moved = true
      // setBounds with the original size: setPosition drifts the size on scaled displays
      win.setBounds({ ...bounds, x: bounds.x + dx, y: bounds.y + dy })
    }, 8)
  }
  miniDrag = d
  // safety net in case the release never arrives
  setTimeout(() => miniDrag === d && stopMiniDrag(), 60_000)
}

function stopMiniDrag(): void {
  if (!miniDrag) return
  clearInterval(miniDrag.timer)
  miniDrag = null
}

function winState(): WindowState {
  return { maximized: win?.isMaximized() ?? false, mini, fullscreen: win?.isFullScreen() ?? false }
}

function setMini(on: boolean): void {
  if (!win || mini === on) return
  if (on && win.isFullScreen()) win.setFullScreen(false)
  mini = on
  if (on) {
    normalBounds = win.isMaximized() ? null : win.getBounds()
    if (win.isMaximized()) win.unmaximize()
    win.setMinimumSize(200, 72)
    win.setMaximizable(false)
    const saved = loadBounds().mini
    const onScreen =
      saved &&
      screen.getAllDisplays().some((d) => {
        const a = d.workArea
        return saved.x + 60 > a.x && saved.x < a.x + a.width - 60 && saved.y >= a.y - 10 && saved.y < a.y + a.height - 40
      })
    if (saved && onScreen) win.setBounds(saved)
    else {
      const area = screen.getDisplayMatching(win.getBounds()).workArea
      win.setBounds({ width: 340, height: 260, x: area.x + area.width - 360, y: area.y + area.height - 280 })
    }
    win.setResizable(true)
    win.setAlwaysOnTop(settings.miniOnTop, 'floating')
  } else {
    win.setAlwaysOnTop(false)
    win.setResizable(true)
    win.setMaximizable(true)
    win.setMinimumSize(980, 640)
    if (normalBounds) win.setBounds(normalBounds)
    else {
      win.setSize(1340, 860)
      win.center()
    }
  }
  send('win:state', winState())
}

function registerIpc(): void {
  ipcMain.handle('library:get', () => library.getSnapshot())
  ipcMain.handle('library:progress', () => library.progress)
  ipcMain.handle('library:rescan', (_e, force: boolean) => library.scan(!!force))
  ipcMain.handle('state:load', () => loadStateSync())
  ipcMain.on('state:save', (_e, s: PersistedState) => {
    void saveState(s)
  })
  ipcMain.on('settings:sync', (_e, s: Settings) => {
    const prevRoot = settings.libraryPath
    const prevAutoUpdate = settings.autoUpdate
    settings = s
    library.setHideDuplicates(s.hideDuplicates)
    if (s.libraryPath && s.libraryPath !== prevRoot) void library.setRoot(s.libraryPath)
    if (s.closeToTray) ensureTray()
    if (mini && win) win.setAlwaysOnTop(s.miniOnTop, 'floating')
    discord?.configure(s.discordRpc, s.discordCovers)
    if (s.autoUpdate !== prevAutoUpdate) updater?.setAuto(s.autoUpdate)
  })
  ipcMain.handle('update:get', () => updater?.get())
  ipcMain.handle('update:check', () => updater?.check())
  ipcMain.on('update:install', () => updater?.install())
  ipcMain.handle('app:gpuActive', () => app.isHardwareAccelerationEnabled())
  ipcMain.on('app:relaunch', async () => {
    quitting = true
    await flushState()
    app.relaunch()
    app.exit(0)
  })
  ipcMain.handle('dialog:folder', async () => {
    if (!win) return null
    const r = await dialog.showOpenDialog(win, {
      title: 'Папка с музыкой',
      defaultPath: settings.libraryPath,
      properties: ['openDirectory']
    })
    return r.canceled ? null : r.filePaths[0]
  })
  ipcMain.handle('shell:showTrack', (_e, id: string) => {
    const t = library.track(id)
    if (t) shell.showItemInFolder(t.path)
  })
  ipcMain.handle('shell:openLibrary', async () => {
    if (!existsSync(settings.libraryPath)) await fsp.mkdir(settings.libraryPath, { recursive: true })
    await shell.openPath(settings.libraryPath)
  })
  ipcMain.handle('shell:openExternal', (_e, url: string) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
  })
  ipcMain.handle('lyrics:get', async (_e, id: string, online: boolean) => {
    const t = library.track(id)
    if (!t) return { synced: null, plain: null, source: 'none' }
    return getLyrics(t, online)
  })
  ipcMain.on('win:minimize', () => win?.minimize())
  ipcMain.on('win:toggleMaximize', () => {
    if (!win || mini) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.on('win:close', () => win?.close())
  ipcMain.on('win:fullscreen', (_e, on: boolean) => {
    if (win && !mini) win.setFullScreen(!!on)
  })
  ipcMain.on('win:mini', (_e, on: boolean) => setMini(on))
  // mini player moves with the cursor while a button is held anywhere outside its controls
  ipcMain.on('mini:dragStart', () => startMiniDrag())
  ipcMain.on('mini:dragEnd', () => stopMiniDrag())
  ipcMain.handle('win:state', () => winState())
  ipcMain.on('player:state', (_e, s: PlayerStateMsg) => {
    const changed = s.playing !== lastPlayer.playing || s.hasTrack !== lastPlayer.hasTrack || s.title !== lastPlayer.title
    lastPlayer = s
    discord?.update(s)
    if (!win) return
    if (changed) {
      updateThumbar()
      updateTray()
      win.setTitle(s.hasTrack ? `${s.title} — ${s.artist}` : 'riplayer')
    }
    if (s.hasTrack) win.setProgressBar(Math.max(0.001, Math.min(1, s.progress)), { mode: s.playing ? 'normal' : 'paused' })
    else win.setProgressBar(-1)
  })
}

app.on('second-instance', showWindow)

app.on('before-quit', () => {
  quitting = true
  discord?.dispose()
})

app.whenReady().then(async () => {
  const state = loadStateSync()
  settings = state.settings
  library = new Library(settings.libraryPath)
  library.hideDuplicates = settings.hideDuplicates
  await library.init()
  library.on('updated', (snap) => send('library:updated', snap))
  library.on('progress', (p) => send('library:progress', p))

  // allow output-device enumeration with labels
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media' || permission === 'speaker-selection')
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media' || permission === 'speaker-selection'))

  registerProtocol()
  registerIpc()
  Menu.setApplicationMenu(null)
  createWindow()
  if (settings.closeToTray) ensureTray()

  updater = new Updater(
    (s) => send('update:status', s),
    () => {
      quitting = true // skip close-to-tray
    }
  )
  updater.setAuto(settings.autoUpdate)

  discord = new DiscordPresence()
  discord.configure(settings.discordRpc, settings.discordCovers)

  library.startWatching()
  void library.scan()
})

app.on('window-all-closed', () => {
  app.quit()
})
