import { useEffect, useMemo, useRef, useState } from 'react'
import { MicVocal, RefreshCw } from 'lucide-react'
import type { LyricsResult, Track } from '../../../shared/types'
import { useUser } from '../store/user'
import { usePlayer } from '../store/player'
import { useActiveLine } from '../lib/hooks'
import { parseLrc } from '../lib/lrc'

const cache = new Map<string, LyricsResult>()

export function useLyrics(track: Track | undefined): { data: LyricsResult | null; loading: boolean; reload: () => void } {
  const online = useUser((s) => s.settings.onlineLyrics)
  const [data, setData] = useState<LyricsResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    if (!track) {
      setData(null)
      return
    }
    const key = `${track.id}:${online}`
    const c = cache.get(key)
    if (c && !nonce) {
      setData(c)
      return
    }
    let alive = true
    setLoading(true)
    setData(null)
    window.rip
      .getLyrics(track.id, online)
      .then((r) => {
        cache.set(key, r)
        if (alive) setData(r)
      })
      .catch(() => alive && setData({ synced: null, plain: null, source: 'none' }))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [track?.id, online, nonce])
  return { data, loading, reload: () => setNonce((n) => n + 1) }
}

export function LyricsView({ track, big = false }: { track: Track | undefined; big?: boolean }): React.JSX.Element {
  const { data, loading } = useLyrics(track)
  const online = useUser((s) => s.settings.onlineLyrics)
  const lines = useMemo(() => (data?.synced ? parseLrc(data.synced) : []), [data])
  const times = useMemo(() => lines.map((l) => l.time), [lines])
  const active = useActiveLine(times)
  const box = useRef<HTMLDivElement>(null)
  const userScroll = useRef(0)

  useEffect(() => {
    if (active < 0 || !box.current) return
    if (Date.now() - userScroll.current < 3500) return
    const el = box.current.querySelector<HTMLElement>(`[data-i="${active}"]`)
    if (!el) return
    const b = box.current
    const top = el.offsetTop - b.clientHeight * 0.38
    b.scrollTo({ top, behavior: 'smooth' })
  }, [active])

  useEffect(() => {
    box.current?.scrollTo({ top: 0 })
  }, [track?.id])

  if (!track) return <div className="lyrics-empty">Ничего не играет</div>
  if (loading)
    return (
      <div className="lyrics-empty">
        <RefreshCw size={22} className="spin" />
        <span>Ищу текст…</span>
      </div>
    )
  if (!data || data.source === 'none')
    return (
      <div className="lyrics-empty">
        <MicVocal size={28} />
        <span>Текст для этого трека не найден</span>
        <small>
          {online
            ? 'Положите рядом с файлом .lrc с тем же именем — плеер подхватит его.'
            : 'Включите поиск текстов в интернете в настройках или положите рядом с файлом .lrc.'}
        </small>
      </div>
    )

  const sourceLabel = data.source === 'lrclib' ? 'Текст: LRCLIB' : data.source === 'file' ? 'Текст из .lrc файла' : 'Текст из тегов файла'

  if (lines.length)
    return (
      <div
        className={`lyrics synced ${big ? 'big' : ''}`}
        ref={box}
        onWheel={() => (userScroll.current = Date.now())}
      >
        <div className="lyrics-pad" />
        {lines.map((l, i) => (
          <p
            key={i}
            data-i={i}
            className={`${i === active ? 'active' : ''} ${i < active ? 'past' : ''} ${!l.text ? 'gap' : ''}`}
            onClick={() => {
              userScroll.current = 0
              usePlayer.getState().seek(l.time)
            }}
          >
            {l.text || '♪'}
          </p>
        ))}
        <div className="lyrics-source">{sourceLabel}</div>
        <div className="lyrics-pad" />
      </div>
    )

  return (
    <div className={`lyrics plain ${big ? 'big' : ''}`} ref={box}>
      {data.plain!.split(/\r?\n/).map((l, i) => (
        <p key={i} className={!l.trim() ? 'gap' : ''}>
          {l || ' '}
        </p>
      ))}
      <div className="lyrics-source">{sourceLabel} · без синхронизации</div>
    </div>
  )
}
