import { useRef, useState, useEffect } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import type { Album, Artist } from '../../../shared/types'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { albumMenu, artistMenu, setDragTracks } from '../lib/actions'
import { albumTypeLabel, nTracks } from '../lib/format'
import { Cover } from './Cover'

function CardPlay({ active, onPlay }: { active: boolean; onPlay: () => void }): React.JSX.Element {
  const playing = usePlayer((s) => s.isPlaying)
  return (
    <button
      className={`card-play ${active ? 'visible' : ''}`}
      onClick={(e) => {
        e.stopPropagation()
        if (active) usePlayer.getState().toggle()
        else onPlay()
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {active && playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />}
    </button>
  )
}

export function AlbumCard({ album, sub = 'artist' }: { album: Album; sub?: 'artist' | 'year' | 'type' }): React.JSX.Element {
  const ctx = usePlayer((s) => s.context)
  const active = ctx?.type === 'album' && ctx.id === album.id
  const open = (): void => useUi.getState().navigate({ name: 'album', id: album.id })
  return (
    <div
      className={`card ${active ? 'active' : ''}`}
      onClick={open}
      onContextMenu={(e) => {
        e.preventDefault()
        useUi.getState().openMenu(e.clientX, e.clientY, albumMenu(album))
      }}
      draggable
      onDragStart={(e) => setDragTracks(e, album.trackIds, album.title)}
    >
      <div className="card-art">
        <Cover id={album.coverId} />
        <CardPlay
          active={active}
          onPlay={() => usePlayer.getState().playTracks(album.trackIds, 0, { type: 'album', id: album.id, label: album.title }, { shuffle: false })}
        />
      </div>
      <div className="card-title" title={album.title}>
        {album.title}
      </div>
      <div className="card-sub">
        {sub === 'artist' && (
          <>
            {album.year ?? '—'} ·{' '}
            <button
              className="link"
              onClick={(e) => {
                e.stopPropagation()
                useUi.getState().navigate({ name: 'artist', id: album.artistId })
              }}
            >
              {album.artist}
            </button>
          </>
        )}
        {sub === 'year' && `${album.year ?? '—'} · ${albumTypeLabel[album.type]}`}
        {sub === 'type' && `${albumTypeLabel[album.type]} · ${nTracks(album.trackIds.length)}`}
      </div>
    </div>
  )
}

export function ArtistCard({ artist }: { artist: Artist }): React.JSX.Element {
  const ctx = usePlayer((s) => s.context)
  const active = ctx?.type === 'artist' && ctx.id === artist.id
  return (
    <div
      className={`card artist-card ${active ? 'active' : ''}`}
      onClick={() => useUi.getState().navigate({ name: 'artist', id: artist.id })}
      onContextMenu={(e) => {
        e.preventDefault()
        useUi.getState().openMenu(e.clientX, e.clientY, artistMenu(artist))
      }}
    >
      <div className="card-art">
        <Cover id={artist.coverId} round artist />
        <CardPlay
          active={active}
          onPlay={() => usePlayer.getState().playTracks(artist.trackIds, 0, { type: 'artist', id: artist.id, label: artist.name }, { shuffle: true })}
        />
      </div>
      <div className="card-title">{artist.name}</div>
      <div className="card-sub">Исполнитель</div>
    </div>
  )
}

export function Shelf({
  title,
  children,
  onMore,
  moreLabel = 'Показать все'
}: {
  title: React.ReactNode
  children: React.ReactNode
  onMore?: () => void
  moreLabel?: string
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })
  const update = (): void => {
    const el = ref.current
    if (!el) return
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 })
  }
  useEffect(() => {
    update()
    const ro = new ResizeObserver(update)
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [children])
  const scroll = (dir: number): void => {
    const el = ref.current!
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' })
  }
  return (
    <section className="shelf">
      <div className="shelf-head">
        <h2>{title}</h2>
        <div className="shelf-actions">
          {onMore && (
            <button className="more-link" onClick={onMore}>
              {moreLabel}
            </button>
          )}
          <button className="icon-btn sm round" disabled={!edges.left} onClick={() => scroll(-1)}>
            <ChevronLeft size={17} />
          </button>
          <button className="icon-btn sm round" disabled={!edges.right} onClick={() => scroll(1)}>
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div className="shelf-row" ref={ref} onScroll={update}>
        {children}
      </div>
    </section>
  )
}
