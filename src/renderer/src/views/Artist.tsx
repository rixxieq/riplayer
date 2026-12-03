import { useMemo, useState } from 'react'
import { useLibrary, resolveTracks } from '../store/library'
import { useUser } from '../store/user'
import { artistMenu } from '../lib/actions'
import { fmtDuration, nAlbums, nTracks } from '../lib/format'
import { Cover } from '../components/Cover'
import { PlayActions } from '../components/Hero'
import { TrackList } from '../components/TrackList'
import { AlbumCard } from '../components/Cards'
import { toTint } from '../lib/color'
import { coverUrl } from '../lib/format'
import type { AlbumType, PlayContext } from '../../../shared/types'

type Filter = 'all' | AlbumType | 'singles'

export function ArtistView({ id }: { id: string }): React.JSX.Element {
  const artist = useLibrary((s) => s.artistById[id])
  const albumById = useLibrary((s) => s.albumById)
  const stats = useUser((s) => s.stats)
  const likes = useUser((s) => s.likes)
  const [filter, setFilter] = useState<Filter>('all')
  const [showAll, setShowAll] = useState(false)

  const tracks = useMemo(() => (artist ? resolveTracks(artist.trackIds) : []), [artist])
  const popular = useMemo(() => {
    const score = (tid: string): number => (stats[tid]?.plays ?? 0) * 10 + (tid in likes ? 15 : 0)
    const ranked = [...tracks].sort((a, b) => score(b.id) - score(a.id) || (b.year ?? 0) - (a.year ?? 0))
    return ranked.slice(0, showAll ? 10 : 5)
  }, [tracks, stats, likes, showAll])
  const featured = useMemo(() => (artist ? resolveTracks(artist.featuredTrackIds) : []), [artist])

  if (!artist) return <div className="empty-page">Исполнитель не найден</div>
  const albums = artist.albumIds.map((a) => albumById[a]).filter(Boolean)
  const counts = {
    album: albums.filter((a) => a.type === 'album').length,
    singles: albums.filter((a) => a.type !== 'album').length
  }
  const shown = albums.filter((a) => filter === 'all' || (filter === 'singles' ? a.type !== 'album' : a.type === filter))
  const ctx: PlayContext = { type: 'artist', id: artist.id, label: artist.name }
  const totalPlays = tracks.reduce((s, t) => s + (stats[t.id]?.plays ?? 0), 0)
  const bg = coverUrl(artist.coverId)

  return (
    <div className="page">
      <div className="artist-hero" style={{ '--tint': toTint(artist.color) } as React.CSSProperties}>
        {bg && <img className="artist-hero-bg" src={bg} alt="" />}
        <div className="artist-hero-shade" />
        <div className="artist-hero-content">
          <Cover id={artist.coverId} round size={180} artist eager />
          <div>
            <span className="kicker">Исполнитель</span>
            <h1 className={artist.name.length > 18 ? 'sm' : ''}>{artist.name}</h1>
            <div className="hero-meta">
              <span>{nAlbums(albums.length)}</span>
              <span>{nTracks(tracks.length)}</span>
              <span>{fmtDuration(artist.duration)}</span>
              {totalPlays > 0 && <span>{totalPlays} прослуш.</span>}
            </div>
          </div>
        </div>
      </div>
      <PlayActions ids={artist.trackIds} context={ctx} menu={() => artistMenu(artist)} />

      <section className="section">
        <h2>Популярное</h2>
        <TrackList tracks={popular} context={{ ...ctx, label: `${artist.name} — популярное` }} header={false} extra="plays" />
        {tracks.length > 5 && (
          <button className="more-link pad" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Свернуть' : 'Ещё'}
          </button>
        )}
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Дискография</h2>
          <div className="chips">
            <button className={`chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>
              Все
            </button>
            {counts.album > 0 && (
              <button className={`chip ${filter === 'album' ? 'on' : ''}`} onClick={() => setFilter('album')}>
                Альбомы · {counts.album}
              </button>
            )}
            {counts.singles > 0 && (
              <button className={`chip ${filter === 'singles' ? 'on' : ''}`} onClick={() => setFilter('singles')}>
                Синглы и EP · {counts.singles}
              </button>
            )}
          </div>
        </div>
        <div className="grid">
          {shown.map((a) => (
            <AlbumCard key={a.id} album={a} sub="year" />
          ))}
        </div>
      </section>

      {featured.length > 0 && (
        <section className="section">
          <h2>При участии</h2>
          <TrackList tracks={featured} context={{ type: 'other', id: `feat:${artist.id}`, label: `${artist.name} — при участии` }} header={false} />
        </section>
      )}

      <section className="section">
        <h2>Все треки</h2>
        <TrackList tracks={tracks} context={ctx} />
      </section>
    </div>
  )
}
