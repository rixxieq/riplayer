import { app, nativeImage } from 'electron'
import { promises as fsp, existsSync, watch, type FSWatcher, type Dirent } from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import { parseFile, type IAudioMetadata } from 'music-metadata'
import type { Album, AlbumType, Artist, LibrarySnapshot, ScanProgress, Track } from '../shared/types'

export const AUDIO_EXT = new Set(['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav', '.webm'])
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png'])
const CACHE_VERSION = 4

/** "2023-03-24", "2024/3/22", "2023.03.24 - Title" -> 20230324; "2023-05" -> 20230500; bare years -> null */
function dateKey(s: string | undefined | null): number | null {
  if (!s) return null
  const m = /(?:^|\D)((?:19|20)\d{2})[-./_ ](\d{1,2})(?:[-./_ ](\d{1,2}))?(?:\D|$)/.exec(s)
  if (!m) return null
  const y = +m[1]
  const mo = +m[2]
  const d = m[3] ? +m[3] : 0
  if (mo < 1 || mo > 12 || d > 31) return null
  return y * 10000 + mo * 100 + d
}

/** Data read from a single file; everything else is derived when the snapshot is built. */
interface RawTrack {
  path: string
  size: number
  mtime: number
  birth: number
  title: string | null
  artist: string | null
  albumArtist: string | null
  album: string | null
  trackNo: number | null
  discNo: number | null
  year: number | null
  /** full release date from tags, YYYYMMDD (month/day may be 00) */
  date: number | null
  genre: string | null
  duration: number
  codec: string
  container: string
  lossless: boolean
  bitrate: number
  sampleRate: number
  bitsPerSample: number | null
  channels: number
  coverId: string | null
  hasLyrics: boolean
  error?: boolean
}

interface CacheFile {
  version: number
  root: string
  files: Record<string, RawTrack>
  covers: Record<string, { color: string | null }>
  /** folder image path -> cover id */
  folderCovers: Record<string, string | null>
}

interface ListedFile {
  path: string
  size: number
  mtime: number
  birth: number
}

// ---------------------------------------------------------------- text helpers

const HOMOGLYPHS: Record<string, string> = {
  a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к', m: 'м', t: 'т', h: 'н', b: 'в'
}

/** aggressive normalisation for comparisons (case, ё, latin look-alikes, punctuation) */
export function norm(s: string | null | undefined): string {
  if (!s) return ''
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[acepoxykmthb]/g, (ch) => HOMOGLYPHS[ch] ?? ch)
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

const FEAT_IN_TITLE = /[([]\s*(?:ft|feat|featuring|при уч\.?)\.?\s+([^)\]]+)[)\]]/i

function stripFeat(title: string): string {
  return title.replace(new RegExp(FEAT_IN_TITLE.source, 'gi'), '').trim()
}

export function splitArtists(s: string | null | undefined): string[] {
  if (!s) return []
  const parts = s
    .split(/\s*(?:,|;|\/|\||&|\s+feat\.?\s+|\s+ft\.?\s+|\s+featuring\s+|\s+x\s+|\s+vs\.?\s+)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean)
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of parts) {
    const k = norm(p)
    if (k && !seen.has(k)) {
      seen.add(k)
      out.push(p)
    }
  }
  return out
}

/** folder names like "Kai Angel [FLAC]" or "Cupsize (mp3)" -> comparable artist key */
function normDir(seg: string): string {
  return norm(seg.replace(/\[[^\]]*\]|\([^)]*\)/g, ''))
}

/** softer normalisation for release titles: keeps punctuation so "Shh..." and "Shh!" stay different */
function softNorm(s: string | null | undefined): string {
  if (!s) return ''
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[acepoxykmthb]/g, (ch) => HOMOGLYPHS[ch] ?? ch)
    .replace(/\s+/g, ' ')
    .trim()
}

function cleanAlbumTitle(s: string): string {
  const t = s
    .replace(/^\s*(?:19|20)\d{2}(?:[.\-]\d{1,2}){0,2}\s*[-–—.]\s*/, '')
    .replace(/\s*[([]\s*(?:disc|disk|cd|диск)\s*\d+\s*[)\]]\s*$/i, '')
    .trim()
  return t || s.trim()
}

/** "2023.03.24 - MARILYN MANSON", "01. Атана (2019)", "(2021) goth tv" -> album-ish name */
function albumFromFolder(seg: string): string {
  return (
    seg
      .replace(/^\s*(?:19|20)\d{2}(?:[.\-]\d{1,2}){0,2}\s*[-–—.]\s*/, '')
      .replace(/^\s*\(\s*(?:19|20)\d{2}\s*\)\s*/, '')
      .replace(/^\s*\d{1,3}\s*[.\-)]\s*/, '')
      .replace(/\s*\((?:19|20)\d{2}\)\s*$/, '')
      .replace(/\s*\[[^\]]*\]\s*/g, ' ')
      .trim() || seg
  )
}

const DISC_DIR = /^(?:disc|disk|cd|диск)\s*\d+/i

function sha(s: string | Buffer, len = 16): string {
  return crypto.createHash('sha1').update(s).digest('hex').slice(0, len)
}

function trackNoFromFile(name: string): number | null {
  const m = /^\s*(\d{1,3})(?:\s*[.\-_)]|\s+)/.exec(name)
  return m ? parseInt(m[1], 10) : null
}

function titleFromFile(name: string): string {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/^\s*\d{1,3}\s*[.\-_)]?\s*/, '')
    .trim()
}

function qualityLabel(t: { lossless: boolean; codec: string; container: string; bitrate: number; bitsPerSample: number | null; sampleRate: number }): string {
  const fmt = (t.container || t.codec || '').toUpperCase().replace('MPEG', 'MP3')
  if (t.lossless) {
    const bits = t.bitsPerSample ? `${t.bitsPerSample}` : ''
    const khz = t.sampleRate ? `${Math.round(t.sampleRate / 100) / 10}` : ''
    return `${fmt || 'LOSSLESS'}${bits || khz ? ` ${[bits, khz].filter(Boolean).join('/')}` : ''}`
  }
  const kb = Math.round(t.bitrate / 1000)
  return `${fmt}${kb ? ` ${kb}` : ''}`
}

function containerName(ext: string, codec: string): string {
  const e = ext.replace('.', '').toUpperCase()
  if (e === 'M4A' || e === 'MP4') return codec.toUpperCase().includes('ALAC') ? 'ALAC' : 'AAC'
  if (e === 'OGG' || e === 'OGA') return codec.toLowerCase().includes('opus') ? 'OPUS' : 'OGG'
  return e
}

/** quality score used to pick the best duplicate */
function qualityScore(t: RawTrack): number {
  if (t.lossless) return 100000 + (t.bitsPerSample ?? 16) * 1000 + t.sampleRate / 1000
  return t.bitrate / 1000
}

// ---------------------------------------------------------------- colors

function dominantColor(img: Electron.NativeImage): string | null {
  const small = img.resize({ width: 32, height: 32, quality: 'good' })
  const bmp = small.toBitmap() // BGRA
  const buckets = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }))
  let tr = 0, tg = 0, tb = 0, tn = 0
  for (let i = 0; i + 3 < bmp.length; i += 4) {
    const b = bmp[i], g = bmp[i + 1], r = bmp[i + 2]
    tr += r; tg += g; tb += b; tn++
    const max = Math.max(r, g, b), min = Math.min(r, g, b)
    const v = max / 255
    const s = max === 0 ? 0 : (max - min) / max
    if (v < 0.18 || s < 0.2) continue
    let h = 0
    const d = max - min
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h = (h * 60 + 360) % 360
    const w = s * s * v
    const bk = buckets[Math.floor(h / 30) % 12]
    bk.w += w; bk.r += r * w; bk.g += g * w; bk.b += b * w
  }
  const best = buckets.reduce((a, b) => (b.w > a.w ? b : a))
  const hex = (r: number, g: number, b: number): string =>
    '#' + [r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('')
  if (best.w > 2) return hex(best.r / best.w, best.g / best.w, best.b / best.w)
  if (tn) return hex(tr / tn, tg / tn, tb / tn)
  return null
}

// ---------------------------------------------------------------- library

export class Library extends EventEmitter {
  root: string
  hideDuplicates = true
  private cache: CacheFile
  private cachePath: string
  readonly coversDir: string
  private snapshot: LibrarySnapshot | null = null
  private byId = new Map<string, Track>()
  private scanning = false
  private rescanQueued = false
  private watcher: FSWatcher | null = null
  private watchTimer: NodeJS.Timeout | null = null
  private coverJobs = new Map<string, Promise<string | null>>()
  progress: ScanProgress = { phase: 'idle', done: 0, total: 0 }

  constructor(root: string) {
    super()
    this.root = root
    const ud = app.getPath('userData')
    this.cachePath = path.join(ud, 'library-cache.json')
    this.coversDir = path.join(ud, 'covers')
    this.cache = { version: CACHE_VERSION, root, files: {}, covers: {}, folderCovers: {} }
  }

  async init(): Promise<void> {
    await fsp.mkdir(this.coversDir, { recursive: true })
    try {
      const data = JSON.parse(await fsp.readFile(this.cachePath, 'utf8')) as CacheFile
      if (data.version === CACHE_VERSION) {
        this.cache = data
        if (path.resolve(data.root).toLowerCase() !== path.resolve(this.root).toLowerCase()) {
          // root changed while the app was closed: keep cover cache, drop file entries
          this.cache.files = {}
          this.cache.root = this.root
        }
      }
    } catch {
      /* no cache yet */
    }
    this.build()
  }

  getSnapshot(): LibrarySnapshot {
    if (!this.snapshot) this.build()
    return this.snapshot!
  }

  track(id: string): Track | undefined {
    return this.byId.get(id)
  }

  coverColor(id: string): string | null {
    return this.cache.covers[id]?.color ?? null
  }

  async setRoot(root: string): Promise<void> {
    if (path.resolve(root).toLowerCase() === path.resolve(this.root).toLowerCase()) return
    this.root = root
    this.cache.root = root
    this.cache.files = {}
    this.build()
    this.emit('updated', this.getSnapshot())
    this.startWatching()
    await this.scan()
  }

  setHideDuplicates(v: boolean): void {
    if (this.hideDuplicates === v) return
    this.hideDuplicates = v
    this.build()
    this.emit('updated', this.getSnapshot())
  }

  startWatching(): void {
    this.watcher?.close()
    this.watcher = null
    if (!existsSync(this.root)) return
    try {
      this.watcher = watch(this.root, { recursive: true }, (_evt, file) => {
        if (file && !AUDIO_EXT.has(path.extname(String(file)).toLowerCase()) && !IMAGE_EXT.has(path.extname(String(file)).toLowerCase()) && path.extname(String(file)) !== '') return
        if (this.watchTimer) clearTimeout(this.watchTimer)
        this.watchTimer = setTimeout(() => void this.scan(), 2000)
      })
      this.watcher.on('error', () => {
        this.watcher?.close()
        this.watcher = null
      })
    } catch {
      this.watcher = null
    }
  }

  private setProgress(p: ScanProgress): void {
    this.progress = p
    this.emit('progress', p)
  }

  /** Recursively scans the root. Unchanged files are taken from the cache. */
  async scan(force = false): Promise<void> {
    if (this.scanning) {
      this.rescanQueued = true
      return
    }
    this.scanning = true
    try {
      if (force) this.cache.files = {}
      this.setProgress({ phase: 'listing', done: 0, total: 0 })
      const { files, images } = await this.listFiles(this.root)
      const seen = new Set(files.map((f) => f.path))
      let changed = false
      for (const p of Object.keys(this.cache.files)) {
        if (!seen.has(p)) {
          delete this.cache.files[p]
          changed = true
        }
      }
      const todo = files.filter((f) => {
        const c = this.cache.files[f.path]
        return !c || c.size !== f.size || Math.abs(c.mtime - f.mtime) > 1
      })
      // folder images may have changed: re-resolve covers for tracks lacking embedded art
      let done = 0
      this.setProgress({ phase: 'parsing', done, total: todo.length })
      let lastEmit = Date.now()
      await pool(todo, 6, async (f) => {
        this.cache.files[f.path] = await this.readFile(f)
        done++
        changed = true
        const now = Date.now()
        if (now - lastEmit > 150 || done === todo.length) {
          lastEmit = now
          this.setProgress({ phase: 'parsing', done, total: todo.length, current: path.basename(f.path) })
        }
      })
      // covers from folder images for tracks without embedded artwork
      this.setProgress({ phase: 'building', done: 0, total: 0 })
      for (const raw of Object.values(this.cache.files)) {
        if (raw.coverId && !raw.coverId.startsWith('f')) continue
        const img = pickFolderImage(path.dirname(raw.path), images)
        const id = img ? await this.folderCover(img) : null
        if (id !== raw.coverId) {
          raw.coverId = id
          changed = true
        }
      }
      if (changed || !this.snapshot || this.snapshot.root !== this.root) {
        this.build()
        await this.saveCache()
        this.emit('updated', this.getSnapshot())
      }
    } catch (err) {
      console.error('scan failed', err)
    } finally {
      this.scanning = false
      this.setProgress({ phase: 'idle', done: 0, total: 0 })
      if (this.rescanQueued) {
        this.rescanQueued = false
        void this.scan()
      }
    }
  }

  private async listFiles(root: string): Promise<{ files: ListedFile[]; images: Map<string, { path: string; size: number; mtime: number }[]> }> {
    const files: ListedFile[] = []
    const images = new Map<string, { path: string; size: number; mtime: number }[]>()
    const visited = new Set<string>()
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 24) return
      let real: string
      try {
        real = (await fsp.realpath(dir)).toLowerCase()
      } catch {
        return
      }
      if (visited.has(real)) return
      visited.add(real)
      let entries: Dirent[]
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true })
      } catch {
        return
      }
      const subdirs: string[] = []
      for (const e of entries) {
        if (e.name.startsWith('.') || e.name === '$RECYCLE.BIN' || e.name === 'System Volume Information') continue
        const p = path.join(dir, e.name)
        let isDir = e.isDirectory()
        let isFile = e.isFile()
        if (e.isSymbolicLink()) {
          try {
            const st = await fsp.stat(p)
            isDir = st.isDirectory()
            isFile = st.isFile()
          } catch {
            continue
          }
        }
        if (isDir) {
          subdirs.push(p)
          continue
        }
        if (!isFile) continue
        const ext = path.extname(e.name).toLowerCase()
        if (AUDIO_EXT.has(ext) || IMAGE_EXT.has(ext)) {
          try {
            const st = await fsp.stat(p)
            const item = { path: p, size: st.size, mtime: Math.floor(st.mtimeMs), birth: Math.floor(st.birthtimeMs || st.mtimeMs) }
            if (AUDIO_EXT.has(ext)) {
              if (st.size > 1024) files.push(item)
            } else {
              const list = images.get(dir) ?? []
              list.push(item)
              images.set(dir, list)
            }
          } catch {
            /* ignore */
          }
        }
      }
      for (const d of subdirs) await walk(d, depth + 1)
    }
    if (existsSync(root)) await walk(root, 0)
    return { files, images }
  }

  private async readFile(f: ListedFile): Promise<RawTrack> {
    const ext = path.extname(f.path).toLowerCase()
    const base: RawTrack = {
      path: f.path,
      size: f.size,
      mtime: f.mtime,
      birth: f.birth,
      title: null,
      artist: null,
      albumArtist: null,
      album: null,
      trackNo: null,
      discNo: null,
      year: null,
      date: null,
      genre: null,
      duration: 0,
      codec: ext.slice(1).toUpperCase(),
      container: containerName(ext, ''),
      lossless: ext === '.flac' || ext === '.wav',
      bitrate: 0,
      sampleRate: 0,
      bitsPerSample: null,
      channels: 2,
      coverId: null,
      hasLyrics: false
    }
    let meta: IAudioMetadata
    try {
      meta = await parseFile(f.path, { duration: false, skipCovers: false })
    } catch {
      return { ...base, error: true }
    }
    const c = meta.common
    const fm = meta.format
    const codec = fm.codec ?? base.codec
    const pic = c.picture?.find((p) => /front|cover/i.test(p.type ?? '')) ?? c.picture?.[0]
    let coverId: string | null = null
    if (pic?.data?.length) coverId = await this.embeddedCover(Buffer.from(pic.data))
    const lyr = (c.lyrics ?? []) as unknown[]
    const hasLyrics = lyr.some((l) => {
      if (typeof l === 'string') return l.trim().length > 0
      const o = l as { text?: string; syncText?: unknown[] }
      return !!(o?.text?.trim() || o?.syncText?.length)
    })
    return {
      ...base,
      title: c.title?.trim() || null,
      artist: c.artist?.trim() || (c.artists?.length ? c.artists.join(', ') : null),
      albumArtist: c.albumArtist?.trim() || c.albumArtists?.join(', ') || null,
      album: c.album?.trim() || null,
      trackNo: c.trackNumber ?? null,
      discNo: c.discNumber ?? null,
      year: c.year ?? (c.date ? parseInt(c.date, 10) || null : null),
      date: dateKey(c.originalDate) ?? dateKey(c.date) ?? dateKey(c.releaseDate),
      genre: c.genres?.[0] ?? null,
      duration: fm.duration ?? 0,
      codec,
      container: containerName(ext, codec),
      lossless: fm.lossless ?? base.lossless,
      bitrate: fm.bitrate ?? (fm.duration ? (f.size * 8) / fm.duration : 0),
      sampleRate: fm.sampleRate ?? 0,
      bitsPerSample: fm.bitsPerSample ?? null,
      channels: fm.numberOfChannels ?? 2,
      coverId,
      hasLyrics
    }
  }

  private embeddedCover(data: Buffer): Promise<string | null> {
    const id = 'e' + sha(data, 15)
    return this.makeCover(id, async () => data)
  }

  private folderCover(img: { path: string; size: number; mtime: number }): Promise<string | null> {
    const key = `${img.path}|${img.size}|${img.mtime}`
    if (key in this.cache.folderCovers) {
      const id = this.cache.folderCovers[key]
      if (!id || existsSync(path.join(this.coversDir, `${id}.jpg`))) return Promise.resolve(id)
    }
    const id = 'f' + sha(key, 15)
    return this.makeCover(id, () => fsp.readFile(img.path)).then((res) => {
      this.cache.folderCovers[key] = res
      return res
    })
  }

  private makeCover(id: string, load: () => Promise<Buffer>): Promise<string | null> {
    const file = path.join(this.coversDir, `${id}.jpg`)
    if (this.cache.covers[id] && existsSync(file)) return Promise.resolve(id)
    const running = this.coverJobs.get(id)
    if (running) return running
    const job = (async () => {
      try {
        const buf = await load()
        const img = nativeImage.createFromBuffer(buf)
        if (img.isEmpty()) return null
        const { width } = img.getSize()
        const big = width > 640 ? img.resize({ width: 640, quality: 'best' }) : img
        const small = img.resize({ width: 160, quality: 'best' })
        await fsp.writeFile(file, big.toJPEG(90))
        await fsp.writeFile(path.join(this.coversDir, `${id}_s.jpg`), small.toJPEG(85))
        this.cache.covers[id] = { color: dominantColor(img) }
        return id
      } catch {
        return null
      } finally {
        this.coverJobs.delete(id)
      }
    })()
    this.coverJobs.set(id, job)
    return job
  }

  private async saveCache(): Promise<void> {
    const tmp = this.cachePath + '.tmp'
    await fsp.writeFile(tmp, JSON.stringify(this.cache))
    await fsp.rename(tmp, this.cachePath)
  }

  // ---------------------------------------------------------------- snapshot

  private build(): void {
    const root = this.root
    const raws = Object.values(this.cache.files)

    interface Pre {
      raw: RawTrack
      rel: string
      dirSegs: string[]
      title: string
      artists: string[]
      albumTitle: string
      groupKey: string
      albumDir: string
      trackNo: number | null
      discNo: number | null
    }

    // 0) the top-level folders are the user's own spelling of artist names ("CUPSIZE" vs the tag's
    //    "Cupsize"): when a credited artist matches such a folder, the folder spelling wins everywhere
    const canonical = new Map<string, string>()
    for (const raw of raws) {
      const seg = path.relative(root, raw.path).split(/[\\/]/)[0]
      if (!seg || seg === path.basename(raw.path)) continue
      const k = normDir(seg)
      if (k && !canonical.has(k)) canonical.set(k, seg.replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim())
    }
    const canonName = (a: string): string => canonical.get(norm(a)) ?? a
    const fixers = [...canonical.values()].map((name) => ({
      name,
      re: new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu')
    }))
    const canonText = (s: string): string => fixers.reduce((acc, f) => acc.replace(f.re, f.name), s)

    // 1) per-file derivations
    const pres: Pre[] = raws.map((raw) => {
      const rel = path.relative(root, raw.path)
      const segs = rel.split(/[\\/]/)
      const fileName = segs[segs.length - 1]
      const dirSegs = segs.slice(0, -1)
      let albumDir = path.dirname(raw.path)
      let disc = raw.discNo
      const last = dirSegs[dirSegs.length - 1]
      if (last && DISC_DIR.test(last)) {
        albumDir = path.dirname(albumDir)
        if (!disc) disc = parseInt(last.replace(/\D+/g, ''), 10) || null
      }
      const title = raw.title || titleFromFile(fileName)
      const artists = splitArtists(raw.artist).map(canonName)
      const fm = FEAT_IN_TITLE.exec(title)
      if (fm) for (const a of splitArtists(fm[1]).map(canonName)) if (!artists.some((x) => norm(x) === norm(a))) artists.push(a)
      const folderAlbum = albumFromFolder(path.basename(albumDir))
      const albumTitle = cleanAlbumTitle(raw.album || (albumDir !== root ? folderAlbum : 'Без альбома'))
      return {
        raw,
        rel,
        dirSegs,
        title,
        artists,
        albumTitle,
        groupKey: `${albumDir.toLowerCase()}|${softNorm(albumTitle)}`,
        albumDir,
        trackNo: raw.trackNo ?? trackNoFromFile(fileName),
        discNo: disc
      }
    })

    // 2) release groups (same folder + same album tag) -> album artist
    const groups = new Map<string, Pre[]>()
    for (const p of pres) {
      const g = groups.get(p.groupKey)
      if (g) g.push(p)
      else groups.set(p.groupKey, [p])
    }
    const groupArtist = new Map<string, string>()
    for (const [key, list] of groups) {
      const counts = new Map<string, { name: string; n: number }>()
      const add = (a: string, w: number): void => {
        const k = norm(a)
        if (!k) return
        const c = counts.get(k)
        if (c) c.n += w
        else counts.set(k, { name: a, n: w })
      }
      for (const p of list) {
        for (const a of p.artists) add(a, 1)
        for (const a of splitArtists(p.raw.albumArtist)) add(canonName(a), 0)
      }
      let aa: string | null = null
      // 1) the library is usually organised as <Artist>/<Release>/...: an ancestor folder named
      //    after one of the credited artists wins over the tags (features, joint albums)
      const segs = path.relative(root, list[0].albumDir).split(/[\\/]/).filter(Boolean)
      for (const seg of segs) {
        const hit = counts.get(normDir(seg))
        if (hit) {
          aa = hit.name
          break
        }
      }
      // 2) album artist tag
      if (!aa) {
        const tagAA = mostCommon(list.map((p) => p.raw.albumArtist).filter(Boolean) as string[])
        if (tagAA) aa = canonName(splitArtists(tagAA)[0] ?? tagAA)
      }
      // 3) the most credited artist
      if (!aa && counts.size) aa = [...counts.values()].sort((a, b) => b.n - a.n)[0].name
      if (!aa && segs.length > 1) aa = albumFromFolder(segs[0])
      groupArtist.set(key, aa || 'Неизвестный исполнитель')
    }

    // 3) albums keyed by artist + title (merges e.g. mp3 and FLAC copies of one release)
    interface AlbumAcc {
      key: string
      pres: Pre[]
      artistNames: string[]
      dirs: Set<string>
    }
    const albumsAcc = new Map<string, AlbumAcc>()
    for (const [gkey, list] of groups) {
      const aa = groupArtist.get(gkey)!
      const akey = `${norm(aa)}|${softNorm(list[0].albumTitle)}`
      const acc = albumsAcc.get(akey) ?? { key: akey, pres: [], artistNames: [], dirs: new Set<string>() }
      acc.pres.push(...list)
      acc.artistNames.push(aa)
      acc.dirs.add(list[0].albumDir)
      albumsAcc.set(akey, acc)
    }

    const artistNameVotes = new Map<string, Map<string, number>>()
    const vote = (name: string): void => {
      const k = norm(name)
      const m = artistNameVotes.get(k) ?? new Map<string, number>()
      m.set(name, (m.get(name) ?? 0) + 1)
      artistNameVotes.set(k, m)
    }

    const tracks: Track[] = []
    const albums: Album[] = []
    let duplicates = 0
    let totalSize = 0

    for (const acc of albumsAcc.values()) {
      const albumArtist = mostCommon(acc.artistNames)!
      acc.artistNames.forEach(vote)
      const artistId = 'ar' + sha(norm(albumArtist), 10)
      const albumId = 'al' + sha(acc.key, 10)
      const title = mostCommon(acc.pres.map((p) => p.albumTitle))!

      // dedupe inside the album: same title and (roughly) same length = same recording
      const byTitle = new Map<string, Pre[]>()
      for (const p of acc.pres) {
        const k = `${norm(stripFeat(p.title))}`
        const l = byTitle.get(k)
        if (l) l.push(p)
        else byTitle.set(k, [p])
      }
      const albumTracks: Track[] = []
      for (const list of byTitle.values()) {
        list.sort((a, b) => qualityScore(b.raw) - qualityScore(a.raw))
        const kept: { id: string; duration: number }[] = []
        list.forEach((p) => {
          const r = p.raw
          const same = kept.find((k) => !r.duration || !k.duration || Math.abs(k.duration - r.duration) <= 4)
          const t: Track = {
            id: 't' + sha(r.path.toLowerCase(), 15),
            path: r.path,
            rel: p.rel,
            title: p.title,
            artist: r.artist ? canonText(r.artist) : albumArtist,
            artists: p.artists.length ? p.artists : [albumArtist],
            album: title,
            albumId,
            albumArtist,
            artistId,
            trackNo: p.trackNo,
            discNo: p.discNo,
            year: r.year,
            genre: r.genre,
            duration: r.duration,
            codec: r.codec,
            container: r.container,
            lossless: r.lossless,
            bitrate: r.bitrate,
            sampleRate: r.sampleRate,
            bitsPerSample: r.bitsPerSample,
            channels: r.channels,
            size: r.size,
            mtime: r.mtime,
            addedAt: r.birth,
            coverId: r.coverId,
            color: r.coverId ? this.cache.covers[r.coverId]?.color ?? null : null,
            hasLyrics: r.hasLyrics
          }
          if (same && this.hideDuplicates) {
            t.dupOf = same.id
            duplicates++
          } else kept.push({ id: t.id, duration: r.duration })
          tracks.push(t)
          totalSize += r.size
          if (!t.dupOf) albumTracks.push(t)
        })
      }
      // when disc numbers are only known for some tracks, untagged ones go first
      albumTracks.sort(
        (a, b) =>
          (a.discNo ?? 1) - (b.discNo ?? 1) ||
          (a.trackNo ?? 999) - (b.trackNo ?? 999) ||
          a.title.localeCompare(b.title, 'ru')
      )
      if (!albumTracks.length) continue

      const years = albumTracks.map((t) => t.year).filter((y): y is number => !!y)
      let year = years.length ? Math.min(...years) : null
      if (!year) {
        const m = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(path.basename([...acc.dirs][0]))
        year = m ? parseInt(m[1], 10) : null
      }
      // release date for ordering inside a year: tags, then a dated folder name like "2023.03.24 - Title"
      const rawDates = acc.pres.map((p) => p.raw.date).filter((d): d is number => !!d && Math.floor(d / 10000) === year)
      let released = rawDates.length ? Math.min(...rawDates) : null
      if (!released) for (const d of acc.dirs) released ??= dateKey(path.basename(d))
      if (!released || (year && Math.floor(released / 10000) !== year)) released = (year ?? 0) * 10000
      const coverId = mostCommon(albumTracks.map((t) => t.coverId).filter(Boolean) as string[]) ?? null
      const relDirs = [...acc.dirs].map((d) => path.relative(root, d)).join('|')
      const n = albumTracks.length
      let type: AlbumType
      const singleHint = /single|сингл/i.test(relDirs)
      const albumHint = /album|альбом/i.test(relDirs)
      if (singleHint && !albumHint) type = n <= 3 ? 'single' : 'ep'
      else if (albumHint && !singleHint) type = n <= 2 ? 'single' : 'album'
      else type = n <= 3 ? 'single' : n <= 6 ? 'ep' : 'album'
      const discs = Math.max(1, ...albumTracks.map((t) => t.discNo ?? 1))
      const losslessAll = albumTracks.every((t) => t.lossless)
      const q = albumTracks[0]
      albums.push({
        id: albumId,
        title,
        artist: albumArtist,
        artistId,
        year,
        released,
        type,
        trackIds: albumTracks.map((t) => t.id),
        duration: albumTracks.reduce((s, t) => s + t.duration, 0),
        coverId,
        color: coverId ? this.cache.covers[coverId]?.color ?? null : null,
        lossless: losslessAll,
        quality: losslessAll || albumTracks.every((t) => !t.lossless) ? qualityLabel(q) : 'MIXED',
        addedAt: Math.max(...albumTracks.map((t) => t.addedAt)),
        discs
      })
      // tracks without their own artwork borrow the album cover
      if (coverId)
        for (const tr of albumTracks) {
          if (!tr.coverId) {
            tr.coverId = coverId
            tr.color = this.cache.covers[coverId]?.color ?? null
          }
        }
    }

    // artists
    const artistsMap = new Map<string, Artist>()
    const displayName = (name: string): string => {
      const votes = artistNameVotes.get(norm(name))
      if (!votes) return name
      return [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0]
    }
    albums.sort((a, b) => a.artist.localeCompare(b.artist, 'ru') || b.released - a.released || a.title.localeCompare(b.title, 'ru'))
    for (const al of albums) {
      let ar = artistsMap.get(al.artistId)
      if (!ar) {
        ar = { id: al.artistId, name: displayName(al.artist), albumIds: [], trackIds: [], featuredTrackIds: [], coverId: null, color: null, duration: 0 }
        artistsMap.set(al.artistId, ar)
      }
      al.artist = ar.name
      ar.albumIds.push(al.id)
      ar.trackIds.push(...al.trackIds)
      ar.duration += al.duration
    }
    const artistByNorm = new Map<string, Artist>()
    for (const ar of artistsMap.values()) {
      artistByNorm.set(norm(ar.name), ar)
      // newest full album cover, else newest release
      const own = ar.albumIds.map((id) => albums.find((a) => a.id === id)!).filter((a) => a.coverId)
      const pick = own.find((a) => a.type === 'album') ?? own[0]
      ar.coverId = pick?.coverId ?? null
      ar.color = pick?.color ?? null
    }
    for (const t of tracks) {
      t.albumArtist = artistsMap.get(t.artistId)?.name ?? t.albumArtist
      if (t.dupOf) continue
      for (const a of t.artists) {
        const ar = artistByNorm.get(norm(a))
        if (ar && ar.id !== t.artistId && !ar.featuredTrackIds.includes(t.id)) ar.featuredTrackIds.push(t.id)
      }
    }

    tracks.sort(
      (a, b) =>
        a.albumArtist.localeCompare(b.albumArtist, 'ru') ||
        (a.year ?? 0) - (b.year ?? 0) ||
        a.album.localeCompare(b.album, 'ru') ||
        (a.discNo ?? 1) - (b.discNo ?? 1) ||
        (a.trackNo ?? 999) - (b.trackNo ?? 999)
    )

    this.byId = new Map(tracks.map((t) => [t.id, t]))
    this.snapshot = {
      root,
      tracks,
      albums,
      artists: [...artistsMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru')),
      scannedAt: Date.now(),
      duplicates,
      totalSize,
      error: existsSync(root) ? undefined : 'Папка библиотеки не найдена'
    }
  }
}

function mostCommon<T>(arr: T[]): T | undefined {
  const m = new Map<T, number>()
  let best: T | undefined
  let bn = 0
  for (const x of arr) {
    const n = (m.get(x) ?? 0) + 1
    m.set(x, n)
    if (n > bn) {
      bn = n
      best = x
    }
  }
  return best
}

function pickFolderImage(
  dir: string,
  images: Map<string, { path: string; size: number; mtime: number }[]>
): { path: string; size: number; mtime: number } | null {
  const tryDir = (d: string): { path: string; size: number; mtime: number } | null => {
    const list = images.get(d)
    if (!list?.length) return null
    const named = list.find((i) => /^(cover|folder|front|album|art)\b/i.test(path.basename(i.path)))
    return named ?? [...list].sort((a, b) => b.size - a.size)[0]
  }
  const own = tryDir(dir)
  if (own) return own
  if (DISC_DIR.test(path.basename(dir))) return tryDir(path.dirname(dir))
  return null
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++]
      await fn(item)
    }
  })
  await Promise.all(workers)
}
