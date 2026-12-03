import { useEffect, useMemo } from 'react'
import { Play, X } from 'lucide-react'
import { useLibrary } from '../store/library'
import { useUi } from '../store/ui'
import { useUser } from '../store/user'
import { usePlayer } from '../store/player'
import { useDebounced } from '../lib/hooks'
import { albumTypeLabel, normalize } from '../lib/format'
import { AlbumCard, ArtistCard } from '../components/Cards'
import { Cover } from '../components/Cover'
import { TrackList } from '../components/TrackList'
import type { Album, Artist, Track } from '../../../shared/types'

function score(hay: string, q: string, words: string[]): number {
  if (!hay) return 0
  if (hay === q) return 100
  if (hay.startsWith(q)) return 80
  if (hay.includes(' ' + q)) return 60
  if (hay.includes(q)) return 45
  if (words.length > 1 && words.every((w) => hay.includes(w))) return 30
  return 0
}

type Top = { kind: 'artist'; v: Artist } | { kind: 'album'; v: Album } | { kind: 'track'; v: Track }

export function SearchView(): React.JSX.Element {
  const raw = useUi((s) => s.query)
  const query = useDebounced(raw, 120)
  const tracks = useLibrary((s) => s.tracks)
  const albums = useLibrary((s) => s.albums)
  const artists = useLibrary((s) => s.artists)
  const recent = useUser((s) => s.recentSearches)

  const index = useMemo(
    () => ({
      tracks: tracks.map((t) => ({ t, title: normalize(t.title), artist: normalize(t.artist), album: normalize(t.album) })),
      albums: albums.map((a) => ({ a, title: normalize(a.title), artist: normalize(a.artist) })),
      artists: artists.map((a) => ({ a, name: normalize(a.name) }))
    }),
    [tracks, albums, artists]
  )

  const res = useMemo(() => {
    const q = normalize(query)
    if (!q) return null
    const words = q.split(' ')
    const ar = index.artists
      .map((x) => ({ v: x.a, s: score(x.name, q, words) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
    const al = index.albums
      .map((x) => ({ v: x.a, s: Math.max(score(x.title, q, words), score(`${x.title} ${x.artist}`, q, words) * 0.8, score(x.artist, q, words) * 0.5) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
    const tr = index.tracks
      .map((x) => ({
        v: x.t,
        s: Math.max(
          score(x.title, q, words),
          score(`${x.title} ${x.artist}`, q, words) * 0.85,
          score(`${x.artist} ${x.title}`, q, words) * 0.85,
          score(x.artist, q, words) * 0.4,
          score(x.album, q, words) * 0.35
        )
      }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
    let top: Top | null = null
    const best = Math.max(ar[0]?.s ?? 0, al[0]?.s ?? 0, tr[0]?.s ?? 0)
    if (best > 0) {
      if ((ar[0]?.s ?? 0) === best) top = { kind: 'artist', v: ar[0].v }
      else if ((al[0]?.s ?? 0) === best) top = { kind: 'album', v: al[0].v }
      else top = { kind: 'track', v: tr[0].v }
    }
    return { artists: ar.map((x) => x.v), albums: al.map((x) => x.v), tracks: tr.map((x) => x.v), top }
  }, [query, index])

  useEffect(() => {
    if (!query.trim()) return
    const id = window.setTimeout(() => useUser.getState().addRecentSearch(query), 1500)
    return () => clearTimeout(id)
  }, [query])

  const nav = useUi.getState().navigate

  if (!res)
    return (
      <div className="page padded">
        {recent.length > 0 && (
          <section className="section">
            <div className="section-head">
              <h2>Недавние запросы</h2>
              <button className="more-link" onClick={() => useUser.getState().clearRecentSearches()}>
                Очистить
              </button>
            </div>
            <div className="chips wrap">
              {recent.map((r) => (
                <button key={r} className="chip" onClick={() => useUi.getState().setQuery(r)}>
                  {r}
                </button>
              ))}
            </div>
          </section>
        )}
        <section className="section">
          <h2>Исполнители</h2>
          <div className="grid">
            {artists.map((a) => (
              <ArtistCard key={a.id} artist={a} />
            ))}
          </div>
        </section>
      </div>
    )

  const nothing = !res.artists.length && !res.albums.length && !res.tracks.length
  const top = res.top

  return (
    <div className="page padded">
      {nothing && (
        <div className="empty-page">
          <h2>Ничего не найдено по запросу «{query}»</h2>
          <p>Проверьте написание или попробуйте другой запрос.</p>
          <button className="btn ghost" onClick={() => useUi.getState().setQuery('')}>
            <X size={15} /> Сбросить
          </button>
        </div>
      )}
      {!nothing && (
        <div className="search-top">
          {top && (
            <section className="top-result-wrap">
              <h2>Лучший результат</h2>
              <div
                className="top-result"
                onClick={() =>
                  top.kind === 'artist'
                    ? nav({ name: 'artist', id: top.v.id })
                    : top.kind === 'album'
                      ? nav({ name: 'album', id: top.v.id })
                      : nav({ name: 'album', id: top.v.albumId })
                }
              >
                <Cover id={top.v.coverId} round={top.kind === 'artist'} artist={top.kind === 'artist'} size={96} />
                <div className="tr-title">{top.kind === 'artist' ? top.v.name : top.v.title}</div>
                <div className="tr-sub">
                  <span className="pill">{top.kind === 'artist' ? 'Исполнитель' : top.kind === 'album' ? albumTypeLabel[top.v.type] : 'Трек'}</span>
                  {top.kind !== 'artist' && <span>{top.kind === 'album' ? top.v.artist : top.v.artist}</span>}
                </div>
                <button
                  className="card-play visible"
                  onClick={(e) => {
                    e.stopPropagation()
                    const p = usePlayer.getState()
                    if (top.kind === 'artist') p.playTracks(top.v.trackIds, 0, { type: 'artist', id: top.v.id, label: top.v.name }, { shuffle: true })
                    else if (top.kind === 'album') p.playTracks(top.v.trackIds, 0, { type: 'album', id: top.v.id, label: top.v.title }, { shuffle: false })
                    else p.playTracks(res.tracks.map((t) => t.id), 0, { type: 'search', label: `Поиск: ${query}` })
                  }}
                >
                  <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />
                </button>
              </div>
            </section>
          )}
          {res.tracks.length > 0 && (
            <section className="top-tracks">
              <h2>Треки</h2>
              <TrackList tracks={res.tracks.slice(0, 5)} context={{ type: 'search', label: `Поиск: ${query}` }} header={false} showAlbum={false} />
            </section>
          )}
        </div>
      )}
      {res.artists.length > 0 && (
        <section className="section">
          <h2>Исполнители</h2>
          <div className="grid">
            {res.artists.slice(0, 12).map((a) => (
              <ArtistCard key={a.id} artist={a} />
            ))}
          </div>
        </section>
      )}
      {res.albums.length > 0 && (
        <section className="section">
          <h2>Альбомы и синглы</h2>
          <div className="grid">
            {res.albums.slice(0, 18).map((a) => (
              <AlbumCard key={a.id} album={a} />
            ))}
          </div>
        </section>
      )}
      {res.tracks.length > 5 && (
        <section className="section">
          <h2>Все треки · {res.tracks.length}</h2>
          <TrackList tracks={res.tracks.slice(0, 200)} context={{ type: 'search', label: `Поиск: ${query}` }} />
        </section>
      )}
    </div>
  )
}
