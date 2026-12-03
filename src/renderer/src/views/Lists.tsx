import { useMemo, useState } from 'react'
import { Heart, Search, Shuffle } from 'lucide-react'
import { useLibrary, resolveTracks } from '../store/library'
import { useUser } from '../store/user'
import { useUi } from '../store/ui'
import { usePlayer } from '../store/player'
import { AlbumCard, ArtistCard } from '../components/Cards'
import { TrackList, type SortState } from '../components/TrackList'
import { Hero, PlayActions } from '../components/Hero'
import { Mosaic } from '../components/Cover'
import { fmtDuration, nTracks, normalize } from '../lib/format'
import { playlistMenu, renamePlaylist } from '../lib/actions'
import type { AlbumType, PlayContext, Track } from '../../../shared/types'

// ---------------------------------------------------------------- artists

export function ArtistsView(): React.JSX.Element {
  const artists = useLibrary((s) => s.artists)
  const [sort, setSort] = useState<'name' | 'tracks' | 'plays'>('name')
  const stats = useUser((s) => s.stats)
  const list = useMemo(() => {
    const plays = (ids: string[]): number => ids.reduce((s, id) => s + (stats[id]?.plays ?? 0), 0)
    const l = [...artists]
    if (sort === 'tracks') l.sort((a, b) => b.trackIds.length - a.trackIds.length)
    if (sort === 'plays') l.sort((a, b) => plays(b.trackIds) - plays(a.trackIds))
    return l
  }, [artists, sort, stats])
  return (
    <div className="page padded">
      <div className="page-title">
        <h1>Исполнители</h1>
        <div className="chips">
          <button className={`chip ${sort === 'name' ? 'on' : ''}`} onClick={() => setSort('name')}>
            По имени
          </button>
          <button className={`chip ${sort === 'tracks' ? 'on' : ''}`} onClick={() => setSort('tracks')}>
            По количеству треков
          </button>
          <button className={`chip ${sort === 'plays' ? 'on' : ''}`} onClick={() => setSort('plays')}>
            По прослушиваниям
          </button>
        </div>
      </div>
      <div className="grid">
        {list.map((a) => (
          <ArtistCard key={a.id} artist={a} />
        ))}
      </div>
      {!list.length && <EmptyLibrary />}
    </div>
  )
}

// ---------------------------------------------------------------- albums

export function AlbumsView(): React.JSX.Element {
  const albums = useLibrary((s) => s.albums)
  const artists = useLibrary((s) => s.artists)
  const [type, setType] = useState<'all' | AlbumType>('all')
  const [sort, setSort] = useState<'new' | 'old' | 'title' | 'artist' | 'added'>('new')
  const [artist, setArtist] = useState('all')
  const list = useMemo(() => {
    let l = albums.filter((a) => (type === 'all' || a.type === type) && (artist === 'all' || a.artistId === artist))
    l = [...l]
    if (sort === 'new') l.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.addedAt - a.addedAt)
    if (sort === 'old') l.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999))
    if (sort === 'title') l.sort((a, b) => a.title.localeCompare(b.title, 'ru'))
    if (sort === 'artist') l.sort((a, b) => a.artist.localeCompare(b.artist, 'ru') || (b.year ?? 0) - (a.year ?? 0))
    if (sort === 'added') l.sort((a, b) => b.addedAt - a.addedAt)
    return l
  }, [albums, type, sort, artist])
  return (
    <div className="page padded">
      <div className="page-title">
        <h1>Альбомы</h1>
        <div className="chips">
          {(
            [
              ['all', 'Все'],
              ['album', 'Альбомы'],
              ['ep', 'EP'],
              ['single', 'Синглы']
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={`chip ${type === k ? 'on' : ''}`} onClick={() => setType(k)}>
              {l}
            </button>
          ))}
        </div>
        <div className="grow" />
        <select className="select" value={artist} onChange={(e) => setArtist(e.target.value)}>
          <option value="all">Все исполнители</option>
          {artists.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select className="select" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="new">Сначала новые</option>
          <option value="old">Сначала старые</option>
          <option value="added">Недавно добавленные</option>
          <option value="title">По названию</option>
          <option value="artist">По исполнителю</option>
        </select>
      </div>
      <div className="grid">
        {list.map((a) => (
          <AlbumCard key={a.id} album={a} />
        ))}
      </div>
      {!albums.length && <EmptyLibrary />}
    </div>
  )
}

// ---------------------------------------------------------------- all tracks

function sortTracks(tracks: Track[], s: SortState, plays: Record<string, { plays: number }>): Track[] {
  if (!s.key) return tracks
  const k = s.key
  const d = s.dir
  const val = (t: Track): string | number => {
    switch (k) {
      case 'title':
        return t.title.toLowerCase()
      case 'artist':
        return t.artist.toLowerCase()
      case 'album':
        return t.album.toLowerCase()
      case 'year':
        return t.year ?? 0
      case 'duration':
        return t.duration
      case 'plays':
        return plays[t.id]?.plays ?? 0
      case 'added':
        return t.addedAt
    }
  }
  return [...tracks].sort((a, b) => {
    const x = val(a)
    const y = val(b)
    if (typeof x === 'string') return x.localeCompare(y as string, 'ru') * d
    return ((x as number) - (y as number)) * d
  })
}

export function TracksView(): React.JSX.Element {
  const tracks = useLibrary((s) => s.tracks)
  const stats = useUser((s) => s.stats)
  const total = useLibrary((s) => s.totalDuration)
  const [sort, setSort] = useState<SortState>({ key: null, dir: 1 })
  const [filter, setFilter] = useState('')
  const list = useMemo(() => {
    const q = normalize(filter)
    const f = q
      ? tracks.filter((t) => normalize(`${t.title} ${t.artist} ${t.album}`).includes(q))
      : tracks
    return sortTracks(f, sort, stats)
  }, [tracks, sort, filter, stats])
  const ctx: PlayContext = { type: 'tracks', label: 'Все треки' }
  return (
    <div className="page padded">
      <div className="page-title">
        <h1>Все треки</h1>
        <span className="muted">
          {nTracks(tracks.length)} · {fmtDuration(total)}
        </span>
        <div className="grow" />
        <div className="filter-box">
          <Search size={15} />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Фильтр" spellCheck={false} />
        </div>
      </div>
      <PlayActions ids={list.map((t) => t.id)} context={ctx} />
      <TrackList tracks={list} context={ctx} sort={sort} onSort={setSort} extra="plays" />
      {!tracks.length && <EmptyLibrary />}
    </div>
  )
}

// ---------------------------------------------------------------- liked

export function LikedView(): React.JSX.Element {
  const likes = useUser((s) => s.likes)
  const byId = useLibrary((s) => s.byId)
  const entries = useMemo(
    () =>
      Object.entries(likes)
        .filter(([id]) => byId[id])
        .sort((a, b) => b[1] - a[1]),
    [likes, byId]
  )
  const tracks = useMemo(() => resolveTracks(entries.map(([id]) => id)), [entries])
  const stamps = entries.map(([, at]) => (at > 1e11 ? at : 0))
  const ctx: PlayContext = { type: 'liked', label: 'Любимые треки' }
  const dur = tracks.reduce((s, t) => s + t.duration, 0)
  return (
    <div className="page">
      <Hero
        art={
          <div className="liked-art">
            <Heart size={72} fill="currentColor" />
          </div>
        }
        kicker="Плейлист"
        title="Любимые треки"
        color="#7c3aed"
        meta={<span>{nTracks(tracks.length)}{tracks.length ? `, ${fmtDuration(dur)}` : ''}</span>}
      />
      <PlayActions ids={tracks.map((t) => t.id)} context={ctx} />
      <TrackList
        tracks={tracks}
        context={ctx}
        extra="liked"
        stamps={stamps}
        emptyText="Нажмите ♡ у любого трека, чтобы он появился здесь (или клавиша L для текущего)."
      />
    </div>
  )
}

// ---------------------------------------------------------------- playlist

export function PlaylistView({ id }: { id: string }): React.JSX.Element {
  const pl = useUser((s) => s.playlists.find((p) => p.id === id))
  useLibrary((s) => s.byId)
  const tracks = useMemo(() => (pl ? resolveTracks(pl.trackIds) : []), [pl])
  if (!pl) return <div className="empty-page">Плейлист не найден</div>
  const ctx: PlayContext = { type: 'playlist', id: pl.id, label: pl.name }
  const dur = tracks.reduce((s, t) => s + t.duration, 0)
  return (
    <div className="page">
      <Hero
        art={<Mosaic ids={tracks.slice(0, 16).map((t) => t.coverId)} />}
        kicker="Плейлист"
        title={pl.name}
        color={tracks[0]?.color}
        meta={
          <>
            <span>{nTracks(tracks.length)}{tracks.length ? `, ${fmtDuration(dur)}` : ''}</span>
            <span>изменён {new Date(pl.updatedAt).toLocaleDateString('ru-RU')}</span>
          </>
        }
      >
        <button className="hero-edit" onClick={() => renamePlaylist(pl)}>
          Переименовать
        </button>
      </Hero>
      <PlayActions ids={tracks.map((t) => t.id)} context={ctx} menu={() => playlistMenu(pl)} />
      <TrackList
        tracks={tracks}
        context={ctx}
        playlistId={pl.id}
        emptyText="Плейлист пуст. Перетащите сюда треки или альбомы из библиотеки, либо используйте «Добавить в плейлист» в меню трека."
      />
    </div>
  )
}

// ---------------------------------------------------------------- shared

export function EmptyLibrary(): React.JSX.Element {
  const root = useLibrary((s) => s.root)
  const err = useLibrary((s) => s.error)
  const progress = useLibrary((s) => s.progress)
  if (progress.phase !== 'idle') return <div className="empty-page">Сканирую библиотеку…</div>
  return (
    <div className="empty-page">
      <h2>{err ?? 'Библиотека пуста'}</h2>
      <p>
        Положите музыку в папку <code>{root}</code> — плеер просканирует все подпапки и сам подхватит новые файлы.
      </p>
      <div className="row-gap">
        <button className="btn primary" onClick={() => void window.rip.openLibrary()}>
          Открыть папку
        </button>
        <button className="btn ghost" onClick={() => useUi.getState().navigate({ name: 'settings' })}>
          Выбрать другую папку
        </button>
      </div>
    </div>
  )
}

export function ShuffleAllButton(): React.JSX.Element {
  const tracks = useLibrary((s) => s.tracks)
  return (
    <button
      className="btn primary"
      disabled={!tracks.length}
      onClick={() => usePlayer.getState().playTracks(tracks.map((t) => t.id), 0, { type: 'tracks', label: 'Вся библиотека' }, { shuffle: true })}
    >
      <Shuffle size={16} /> Перемешать всё
    </button>
  )
}
