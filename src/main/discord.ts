/**
 * Discord Rich Presence ("Слушает riplayer": track, artist, album, cover, progress).
 *
 * Talks to the Discord desktop client directly over its local IPC pipe
 * (\\?\pipe\discord-ipc-0..9) — no helper exe, no dependency. Reconnects when Discord is started
 * later. Frame format: [int32 LE opcode][int32 LE length][utf8 JSON].
 *
 * Covers: Discord only shows https images (or assets uploaded to the app), and the library's covers
 * are local files, so the album cover is looked up online by artist + album + title: Deezer first
 * (best coverage for Russian artists), then iTunes. Optional, cached on disk, misses too.
 */
import net from 'node:net'
import crypto from 'node:crypto'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { promises as fsp, readFileSync } from 'node:fs'
import { app, net as enet } from 'electron'
import type { PlayerStateMsg } from '../shared/types'

export const DISCORD_CLIENT_ID = '1577749877054767287'

const OP_HANDSHAKE = 0
const OP_FRAME = 1
const OP_CLOSE = 2
const OP_PING = 3
const OP_PONG = 4
const MAX_FRAME = 1024 * 1024

function pipePath(i: number): string {
  if (process.platform === 'win32') return `\\\\?\\pipe\\discord-ipc-${i}`
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || '/tmp'
  return `${base.replace(/\/$/, '')}/discord-ipc-${i}`
}

function tryConnect(p: string): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection(p)
    const timer = setTimeout(() => {
      sock.destroy()
      reject(new Error('timeout'))
    }, 1500)
    sock.once('connect', () => {
      clearTimeout(timer)
      sock.removeAllListeners('error')
      resolve(sock)
    })
    sock.once('error', (err) => {
      clearTimeout(timer)
      sock.destroy()
      reject(err)
    })
  })
}

class DiscordIpc extends EventEmitter {
  private socket: net.Socket | null = null
  private ready = false
  private connecting: Promise<boolean> | null = null
  private buffer = Buffer.alloc(0)

  constructor(private clientId: string) {
    super()
  }

  get isReady(): boolean {
    return this.ready && !!this.socket && !this.socket.destroyed
  }

  /** true once Discord answered READY, false if it isn't running */
  connect(): Promise<boolean> {
    if (this.isReady) return Promise.resolve(true)
    if (this.connecting) return this.connecting
    this.connecting = (async () => {
      this.teardown()
      for (let i = 0; i < 10; i++) {
        let sock: net.Socket
        try {
          sock = await tryConnect(pipePath(i))
        } catch {
          continue
        }
        if (await this.handshake(sock)) return true
      }
      return false
    })().finally(() => {
      this.connecting = null
    })
    return this.connecting
  }

  private handshake(sock: net.Socket): Promise<boolean> {
    return new Promise((resolve) => {
      this.socket = sock
      this.buffer = Buffer.alloc(0)
      const done = (ok: boolean): void => {
        clearTimeout(timer)
        this.off('ready', onReady)
        this.off('disconnected', onFail)
        resolve(ok)
      }
      const onReady = (): void => done(true)
      const onFail = (): void => done(false)
      const timer = setTimeout(() => {
        this.teardown()
        done(false)
      }, 5000)
      this.once('ready', onReady)
      this.once('disconnected', onFail)
      sock.on('data', (chunk: Buffer) => this.onData(chunk))
      sock.on('error', () => {})
      sock.on('close', () => {
        if (this.socket !== sock) return
        this.socket = null
        this.ready = false
        this.emit('disconnected')
      })
      this.write(OP_HANDSHAKE, { v: 1, client_id: this.clientId })
    })
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk])
    while (this.buffer.length >= 8) {
      const op = this.buffer.readInt32LE(0)
      const len = this.buffer.readInt32LE(4)
      if (len < 0 || len > MAX_FRAME) return this.teardown()
      if (this.buffer.length < 8 + len) return
      const body = this.buffer.subarray(8, 8 + len)
      this.buffer = this.buffer.subarray(8 + len)
      this.onFrame(op, body)
    }
  }

  private onFrame(op: number, body: Buffer): void {
    if (op === OP_PING) return void this.writeRaw(OP_PONG, body)
    if (op === OP_CLOSE) return this.teardown()
    let msg: { evt?: string; data?: unknown }
    try {
      msg = JSON.parse(body.toString('utf8'))
    } catch {
      return
    }
    if (process.env.RIP_DISCORD_DEBUG) console.log('[discord] <-', JSON.stringify(msg).slice(0, 400))
    if (msg.evt === 'READY') {
      this.ready = true
      this.emit('ready')
    } else if (msg.evt === 'ERROR') console.warn('[discord] error:', msg.data)
  }

  private write(op: number, payload: unknown): boolean {
    return this.writeRaw(op, Buffer.from(JSON.stringify(payload), 'utf8'))
  }

  private writeRaw(op: number, body: Buffer): boolean {
    const sock = this.socket
    if (!sock || sock.destroyed) return false
    const header = Buffer.alloc(8)
    header.writeInt32LE(op, 0)
    header.writeInt32LE(body.length, 4)
    sock.write(Buffer.concat([header, body]))
    return true
  }

  /** null clears the presence */
  setActivity(activity: object | null): boolean {
    if (!this.isReady) return false
    return this.write(OP_FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: crypto.randomUUID() })
  }

  private teardown(): void {
    const sock = this.socket
    this.socket = null
    this.ready = false
    this.buffer = Buffer.alloc(0)
    if (sock && !sock.destroyed) sock.destroy()
  }

  destroy(): void {
    if (this.isReady) this.setActivity(null)
    const sock = this.socket
    this.socket = null
    this.ready = false
    if (sock && !sock.destroyed) sock.end() // lets the clear frame flush
  }
}

// ------------------------------------------------------------------ covers

const COVER_TTL_MISS = 3 * 24 * 3600 * 1000

class CoverLookup {
  private cache: Record<string, { url: string | null; at: number }> = {}
  private file = path.join(app.getPath('userData'), 'discord-covers.json')
  private jobs = new Map<string, Promise<string | null>>()
  private saveTimer: NodeJS.Timeout | null = null

  constructor() {
    try {
      this.cache = JSON.parse(readFileSync(this.file, 'utf8'))
    } catch {
      /* first run */
    }
  }

  /** cached result without waiting; undefined = not looked up yet */
  peek(artist: string, album: string): string | null | undefined {
    const hit = this.cache[key(artist, album)]
    if (!hit) return undefined
    if (!hit.url && Date.now() - hit.at > COVER_TTL_MISS) return undefined
    return hit.url
  }

  get(artist: string, album: string, title: string): Promise<string | null> {
    const k = key(artist, album)
    const known = this.peek(artist, album)
    if (known !== undefined) return Promise.resolve(known)
    const running = this.jobs.get(k)
    if (running) return running
    const job = this.lookup(artist, album, title)
      .catch(() => null)
      .then((url) => {
        this.cache[k] = { url, at: Date.now() }
        this.scheduleSave()
        return url
      })
      .finally(() => this.jobs.delete(k))
    this.jobs.set(k, job)
    return job
  }

  private async lookup(artist: string, album: string, title: string): Promise<string | null> {
    const mainArtist = artist.split(/\s*(?:,|&|feat\.?|ft\.?|\/)\s*/i)[0]
    const wantArtist = norm(mainArtist)
    const wantAlbum = norm(album)
    const wantTitle = norm(title)
    const artistOk = (name: string | undefined): boolean => {
      const a = norm(name ?? '')
      return !!a && (a.includes(wantArtist) || wantArtist.includes(a))
    }
    const same = (a: string | undefined, b: string): boolean => {
      const x = norm(a ?? '')
      return !!x && !!b && (x === b || x.includes(b) || b.includes(x))
    }
    const getJson = async <T>(url: string): Promise<T | null> => {
      const res = await enet.fetch(url, { headers: { 'User-Agent': 'riplayer/1.0 (desktop music player)' } })
      return res.ok ? ((await res.json()) as T) : null
    }

    // 1) Deezer track search: best coverage for these artists; prefer the track from this album
    type DzTrack = { title?: string; artist?: { name?: string }; album?: { title?: string; cover_xl?: string } }
    const dz = await getJson<{ data?: DzTrack[] }>(`https://api.deezer.com/search?q=${encodeURIComponent(`${mainArtist} ${title}`)}&limit=25`).catch(() => null)
    const tracks = (dz?.data ?? []).filter((t) => artistOk(t.artist?.name) && t.album?.cover_xl)
    const byAlbum = tracks.find((t) => norm(t.album?.title ?? '') === wantAlbum) ?? tracks.find((t) => same(t.album?.title, wantAlbum))
    const byTitle = tracks.find((t) => norm(t.title ?? '') === wantTitle)
    if (byAlbum ?? byTitle) return (byAlbum ?? byTitle)!.album!.cover_xl!

    // 2) Deezer album search
    type DzAlbum = { title?: string; artist?: { name?: string }; cover_xl?: string }
    const dza = await getJson<{ data?: DzAlbum[] }>(`https://api.deezer.com/search/album?q=${encodeURIComponent(`${mainArtist} ${album}`)}&limit=15`).catch(() => null)
    const al = (dza?.data ?? []).find((a) => artistOk(a.artist?.name) && same(a.title, wantAlbum) && a.cover_xl)
    if (al) return al.cover_xl!

    // 3) iTunes
    type It = { artistName?: string; collectionName?: string; trackName?: string; artworkUrl100?: string }
    const big = (r: It): string | null => r.artworkUrl100?.replace(/\/\d+x\d+bb\./, '/600x600bb.') ?? null
    const it = await getJson<{ results?: It[] }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(`${mainArtist} ${album}`)}&media=music&entity=album&limit=15`
    ).catch(() => null)
    const hit = (it?.results ?? []).find((r) => artistOk(r.artistName) && same(r.collectionName, wantAlbum))
    return hit ? big(hit) : null
  }

  private scheduleSave(): void {
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      void fsp.writeFile(this.file, JSON.stringify(this.cache)).catch(() => {})
    }, 2000)
  }
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\(.*?\)|\[.*?\]|- (single|ep)$/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '')
}
const key = (artist: string, album: string): string => `${norm(artist)}|${norm(album)}`

// ------------------------------------------------------------------ presence

const TRACK_SWITCH_DEBOUNCE_MS = 700 // don't spam Discord while flicking through tracks
const SEEK_RESYNC_SEC = 3.5
const RECONNECT_MS = 15000

function field(s: string, fallback: string): string {
  let v = (s || '').trim()
  if (v.length > 128) v = v.slice(0, 125).trimEnd() + '...'
  if (v.length >= 2) return v
  return v ? `${v}​` : fallback // Discord wants 2..128 chars
}

export class DiscordPresence {
  private client = new DiscordIpc(DISCORD_CLIENT_ID)
  private covers = new CoverLookup()
  private latest: PlayerStateMsg | null = null
  private shown: { identity: string; position: number; at: number } | null = null
  private debounce: NodeJS.Timeout | null = null
  private reconnectTimer: NodeJS.Timeout | null = null
  private enabled = false
  private lookupCovers = true

  constructor() {
    this.client.on('ready', () => {
      if (!this.enabled) return this.client.destroy() // switched off while connecting
      this.shown = null
      this.sync(true)
    })
    this.client.on('disconnected', () => {
      this.shown = null
      this.scheduleReconnect()
    })
  }

  configure(enabled: boolean, covers: boolean): void {
    const coversChanged = covers !== this.lookupCovers
    this.lookupCovers = covers
    if (enabled !== this.enabled) {
      this.enabled = enabled
      if (enabled) void this.client.connect().then((ok) => !ok && this.scheduleReconnect())
      else {
        this.cancelDebounce()
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
        this.reconnectTimer = null
        this.shown = null
        this.client.destroy() // clears the presence and closes the pipe
      }
    } else if (coversChanged && enabled) {
      this.shown = null
      this.sync(true)
    }
  }

  update(s: PlayerStateMsg): void {
    this.latest = s
    this.sync(false)
  }

  dispose(): void {
    this.enabled = false
    this.cancelDebounce()
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.client.destroy()
  }

  private scheduleReconnect(): void {
    if (!this.enabled || this.reconnectTimer) return
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null
      if (!this.enabled) return
      if (!(await this.client.connect())) this.scheduleReconnect()
    }, RECONNECT_MS)
  }

  private sync(immediate: boolean): void {
    if (!this.enabled) return
    const s = this.latest
    if (!s || !s.playing || !s.hasTrack) {
      this.cancelDebounce()
      if (this.shown) {
        this.client.setActivity(null)
        this.shown = null
      }
      return
    }
    if (!this.client.isReady) return // re-synced from 'ready'

    const cover = this.lookupCovers ? this.covers.peek(s.albumArtist || s.artist, s.album) : null
    const identity = [s.trackId, s.speed, cover ?? ''].join('|')
    const now = Date.now()
    if (this.shown && this.shown.identity === identity) {
      const expected = this.shown.position + ((now - this.shown.at) / 1000) * s.speed
      if (Math.abs(s.position - expected) <= SEEK_RESYNC_SEC) return // still accurate
      return this.apply(s, identity, cover ?? null) // seek / resume
    }
    if (immediate) {
      this.apply(s, identity, cover ?? null)
      // cover not known yet: show without it now, re-sync once the lookup finishes
      if (this.lookupCovers && cover === undefined && s.album) {
        const trackId = s.trackId
        void this.covers.get(s.albumArtist || s.artist, s.album, s.title).then((url) => {
          if (url && this.latest?.trackId === trackId) this.sync(true)
        })
      }
      return
    }
    if (!this.debounce) {
      this.debounce = setTimeout(() => {
        this.debounce = null
        this.sync(true)
      }, TRACK_SWITCH_DEBOUNCE_MS)
    }
  }

  private apply(s: PlayerStateMsg, identity: string, cover: string | null): void {
    this.cancelDebounce()
    const now = Date.now()
    const duration = Math.max(1, s.duration)
    const position = Math.min(duration, Math.max(0, s.position))
    const speed = s.speed > 0 ? s.speed : 1
    const start = Math.round(now / 1000 - position / speed)
    const activity: Record<string, unknown> = {
      type: 2, // LISTENING
      status_display_type: 2, // member list: "Listening to <track title>"
      details: field(s.title, 'Без названия'),
      state: field(s.artist, 'Неизвестный исполнитель'),
      timestamps: { start, end: start + Math.round(duration / speed) },
      instance: false
    }
    // cover only, like Spotify: large_text would add the album as an extra line in the card
    if (cover) activity.assets = { large_image: cover }
    if (this.client.setActivity(activity)) this.shown = { identity, position: s.position, at: now }
  }

  private cancelDebounce(): void {
    if (this.debounce) clearTimeout(this.debounce)
    this.debounce = null
  }
}
