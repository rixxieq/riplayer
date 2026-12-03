import type { Album, AlbumType, Track } from '../../../shared/types'

export function fmtTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) sec = 0
  const s = Math.floor(sec % 60)
  const m = Math.floor(sec / 60) % 60
  const h = Math.floor(sec / 3600)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

export function fmtDuration(sec: number): string {
  const h = Math.floor(sec / 3600)
  const m = Math.round((sec % 3600) / 60)
  if (h) return `${h} ч ${m} мин`
  return `${m} мин`
}

export function plural(n: number, forms: [string, string, string]): string {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return forms[2]
  if (b > 1 && b < 5) return forms[1]
  if (b === 1) return forms[0]
  return forms[2]
}

export const nTracks = (n: number): string => `${n} ${plural(n, ['трек', 'трека', 'треков'])}`
export const nAlbums = (n: number): string => `${n} ${plural(n, ['релиз', 'релиза', 'релизов'])}`
export const nPlays = (n: number): string => `${n} ${plural(n, ['прослушивание', 'прослушивания', 'прослушиваний'])}`

export function fmtSize(bytes: number): string {
  if (bytes > 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} ГБ`
  if (bytes > 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} МБ`
  return `${Math.round(bytes / 1024)} КБ`
}

export function timeAgo(ts: number): string {
  const d = (Date.now() - ts) / 1000
  if (d < 60) return 'только что'
  if (d < 3600) {
    const m = Math.floor(d / 60)
    return `${m} ${plural(m, ['минуту', 'минуты', 'минут'])} назад`
  }
  if (d < 86400) {
    const h = Math.floor(d / 3600)
    return `${h} ${plural(h, ['час', 'часа', 'часов'])} назад`
  }
  if (d < 2 * 86400) return 'вчера'
  if (d < 7 * 86400) {
    const n = Math.floor(d / 86400)
    return `${n} ${plural(n, ['день', 'дня', 'дней'])} назад`
  }
  return new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
}

export const albumTypeLabel: Record<AlbumType, string> = { album: 'Альбом', ep: 'EP', single: 'Сингл' }

export function trackQuality(t: Track): string {
  if (t.lossless) {
    const parts = [t.bitsPerSample ? `${t.bitsPerSample} бит` : '', t.sampleRate ? `${(t.sampleRate / 1000).toFixed(1).replace('.0', '')} кГц` : '']
    return `${t.container} · ${parts.filter(Boolean).join(' / ')}`
  }
  return `${t.container} · ${Math.round(t.bitrate / 1000)} кбит/с`
}

export function albumSubtitle(a: Album): string {
  return [albumTypeLabel[a.type], a.year].filter(Boolean).join(' · ')
}

export const coverUrl = (id: string | null | undefined, small = false): string | null =>
  id ? `rip://cover/${id}${small ? '_s' : ''}` : null

export const audioUrl = (id: string): string => `rip://audio/${id}`

export function greeting(): string {
  const h = new Date().getHours()
  if (h < 5) return 'Доброй ночи'
  if (h < 12) return 'Доброе утро'
  if (h < 18) return 'Добрый день'
  return 'Добрый вечер'
}

export function shuffleArray<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function normalize(s: string): string {
  return s.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim()
}

export const uid = (): string => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
