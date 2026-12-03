import { app, net } from 'electron'
import { promises as fsp, existsSync } from 'node:fs'
import path from 'node:path'
import { parseFile } from 'music-metadata'
import type { LyricsResult, Track } from '../shared/types'

const NEG_TTL = 3 * 24 * 3600 * 1000

function cacheDir(): string {
  return path.join(app.getPath('userData'), 'lyrics')
}

function fmtTs(ms: number): string {
  const s = ms / 1000
  const m = Math.floor(s / 60)
  const rest = (s - m * 60).toFixed(2).padStart(5, '0')
  return `[${String(m).padStart(2, '0')}:${rest}]`
}

const looksSynced = (s: string): boolean => /^\s*\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/m.test(s)

async function fromSidecar(t: Track): Promise<LyricsResult | null> {
  const base = t.path.replace(/\.[^.\\/]+$/, '')
  for (const ext of ['.lrc', '.LRC', '.txt']) {
    const p = base + ext
    if (existsSync(p)) {
      const text = await fsp.readFile(p, 'utf8')
      if (text.trim()) return looksSynced(text) ? { synced: text, plain: null, source: 'file' } : { synced: null, plain: text, source: 'file' }
    }
  }
  return null
}

async function fromTags(t: Track): Promise<LyricsResult | null> {
  try {
    const meta = await parseFile(t.path, { skipCovers: true, duration: false })
    const items = (meta.common.lyrics ?? []) as unknown[]
    for (const it of items) {
      if (typeof it === 'string') {
        if (it.trim()) return looksSynced(it) ? { synced: it, plain: null, source: 'tags' } : { synced: null, plain: it, source: 'tags' }
        continue
      }
      const o = it as { text?: string; syncText?: { text: string; timestamp?: number }[] }
      if (o.syncText?.length && o.syncText.some((l) => typeof l.timestamp === 'number')) {
        const lrc = o.syncText.map((l) => `${fmtTs(l.timestamp ?? 0)}${l.text}`).join('\n')
        return { synced: lrc, plain: null, source: 'tags' }
      }
      if (o.text?.trim()) return looksSynced(o.text) ? { synced: o.text, plain: null, source: 'tags' } : { synced: null, plain: o.text, source: 'tags' }
    }
  } catch {
    /* ignore */
  }
  return null
}

async function getJson(url: string): Promise<unknown> {
  const res = await net.fetch(url, { headers: { 'User-Agent': 'riplayer/1.0 (desktop music player)' } })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

interface LrcLibItem {
  trackName?: string
  artistName?: string
  duration?: number
  syncedLyrics?: string | null
  plainLyrics?: string | null
  instrumental?: boolean
}

async function fromLrclib(t: Track): Promise<LyricsResult | null> {
  const title = t.title.replace(/\s*[([](?:ft|feat|featuring)\.?\s+[^)\]]+[)\]]/gi, '').trim()
  const artist = t.artists[0] ?? t.albumArtist
  const q = new URLSearchParams({ artist_name: artist, track_name: title, album_name: t.album })
  if (t.duration) q.set('duration', String(Math.round(t.duration)))
  let item = (await getJson(`https://lrclib.net/api/get?${q}`)) as LrcLibItem | null
  if (!item || (!item.syncedLyrics && !item.plainLyrics)) {
    const s = new URLSearchParams({ track_name: title, artist_name: artist })
    const list = ((await getJson(`https://lrclib.net/api/search?${s}`)) as LrcLibItem[] | null) ?? []
    const scored = list
      .filter((x) => x.syncedLyrics || x.plainLyrics)
      .map((x) => ({ x, d: Math.abs((x.duration ?? 0) - t.duration) }))
      .filter((x) => !t.duration || x.d <= 6)
      .sort((a, b) => Number(!!b.x.syncedLyrics) - Number(!!a.x.syncedLyrics) || a.d - b.d)
    item = scored[0]?.x ?? null
  }
  if (!item) return null
  if (item.syncedLyrics) return { synced: item.syncedLyrics, plain: item.plainLyrics ?? null, source: 'lrclib' }
  if (item.plainLyrics) return { synced: null, plain: item.plainLyrics, source: 'lrclib' }
  return null
}

export async function getLyrics(t: Track, online: boolean): Promise<LyricsResult> {
  const none: LyricsResult = { synced: null, plain: null, source: 'none' }
  const local = (await fromSidecar(t)) ?? (t.hasLyrics ? await fromTags(t) : null)
  if (local) return local
  if (!online) return none
  const file = path.join(cacheDir(), `${t.id}.json`)
  try {
    const cached = JSON.parse(await fsp.readFile(file, 'utf8')) as { at: number; res: LyricsResult }
    if (cached.res.source !== 'none' || Date.now() - cached.at < NEG_TTL) return cached.res
  } catch {
    /* not cached */
  }
  try {
    const res = (await fromLrclib(t)) ?? none
    await fsp.mkdir(cacheDir(), { recursive: true })
    await fsp.writeFile(file, JSON.stringify({ at: Date.now(), res }))
    return res
  } catch {
    return none
  }
}
