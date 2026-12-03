import { useMemo } from 'react'
import { Heart } from 'lucide-react'
import { useLibrary, resolveTracks } from '../store/library'
import { useUser } from '../store/user'
import { useUi } from '../store/ui'
import { albumMenu } from '../lib/actions'
import { albumTypeLabel, fmtDuration, nTracks } from '../lib/format'
import { Cover } from '../components/Cover'
import { Hero, PlayActions } from '../components/Hero'
import { TrackList } from '../components/TrackList'
import { AlbumCard, Shelf } from '../components/Cards'
import type { PlayContext } from '../../../shared/types'

export function AlbumView({ id }: { id: string }): React.JSX.Element {
  const album = useLibrary((s) => s.albumById[id])
  const artist = useLibrary((s) => (album ? s.artistById[album.artistId] : undefined))
  const albums = useLibrary((s) => s.albums)
  const likes = useUser((s) => s.likes)
  const tracks = useMemo(() => (album ? resolveTracks(album.trackIds) : []), [album])
  if (!album) return <div className="empty-page">Альбом не найден</div>
  const ctx: PlayContext = { type: 'album', id: album.id, label: album.title }
  const allLiked = tracks.length > 0 && tracks.every((t) => t.id in likes)
  const more = albums.filter((a) => a.artistId === album.artistId && a.id !== album.id)
  const plays = tracks.reduce((s, t) => s + (useUser.getState().stats[t.id]?.plays ?? 0), 0)

  return (
    <div className="page">
      <Hero
        art={<Cover id={album.coverId} eager />}
        kicker={albumTypeLabel[album.type]}
        title={album.title}
        color={album.color}
        meta={
          <>
            {artist && (
              <button className="hero-artist" onClick={() => useUi.getState().navigate({ name: 'artist', id: artist.id })}>
                <Cover id={artist.coverId} size={24} round small artist />
                <b>{artist.name}</b>
              </button>
            )}
            {album.year && <span>{album.year}</span>}
            <span>{nTracks(tracks.length)}, {fmtDuration(album.duration)}</span>
            {plays > 0 && <span>{plays} прослуш.</span>}
            <span className="quality-pill">{album.quality}</span>
          </>
        }
      />
      <PlayActions ids={album.trackIds} context={ctx} menu={() => albumMenu(album)}>
        <button
          className={`icon-btn lg like ${allLiked ? 'on' : ''}`}
          title={allLiked ? 'Убрать все из любимых' : 'Добавить все в любимые'}
          onClick={() => {
            useUser.getState().setLiked(album.trackIds, !allLiked)
            useUi.getState().toast(allLiked ? 'Альбом убран из любимых' : 'Все треки альбома в любимых', 'success')
          }}
        >
          <Heart size={26} fill={allLiked ? 'currentColor' : 'none'} />
        </button>
      </PlayActions>
      <TrackList tracks={tracks} context={ctx} showAlbum={false} showCover={false} numbering="trackNo" discHeaders />
      {more.length > 0 && (
        <Shelf title={`Ещё от ${album.artist}`} onMore={() => useUi.getState().navigate({ name: 'artist', id: album.artistId })} moreLabel="Дискография">
          {more.map((a) => (
            <AlbumCard key={a.id} album={a} sub="year" />
          ))}
        </Shelf>
      )}
    </div>
  )
}
