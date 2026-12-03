import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpDown, ChevronDown, ChevronUp, Clock3, Disc3, Ellipsis, Play } from 'lucide-react'
import type { PlayContext, Track } from '../../../shared/types'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { useUser } from '../store/user'
import { setDragTracks, trackMenu } from '../lib/actions'
import { fmtTime, nTracks, timeAgo } from '../lib/format'
import { Cover } from './Cover'
import { ArtistLinks } from './ArtistLinks'
import { LikeButton } from './PlayerBar'

export type SortKey = 'title' | 'artist' | 'album' | 'year' | 'duration' | 'plays' | 'added'
export interface SortState {
  key: SortKey | null
  dir: 1 | -1
}

interface Props {
  tracks: Track[]
  context: PlayContext
  showCover?: boolean
  showAlbum?: boolean
  numbering?: 'index' | 'trackNo'
  extra?: 'plays' | 'added' | 'liked' | 'played' | null
  /** timestamp per row for extra = 'liked' / 'played' */
  stamps?: number[]
  discHeaders?: boolean
  playlistId?: string
  sort?: SortState
  onSort?: (s: SortState) => void
  header?: boolean
  /** play the whole list starting from the clicked row (default) or only the clicked track */
  emptyText?: string
}

const MOVE_TYPE = 'application/x-riplayer-row'

export function TrackList({
  tracks,
  context,
  showCover = true,
  showAlbum = true,
  numbering = 'index',
  extra = null,
  stamps,
  discHeaders = false,
  playlistId,
  sort,
  onSort,
  header = true,
  emptyText = 'Здесь пока пусто'
}: Props): React.JSX.Element {
  const currentId = usePlayer((s) => s.queue[s.index])
  const playing = usePlayer((s) => s.isPlaying)
  const stats = useUser((s) => (extra === 'plays' ? s.stats : null))
  const [sel, setSel] = useState<Set<number>>(new Set())
  const anchor = useRef<number>(-1)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const ids = useMemo(() => tracks.map((t) => t.id), [tracks])
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => setSel(new Set()), [tracks])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!sel.size) return
      if (e.target instanceof Element && e.target.closest('input, textarea')) return
      if (e.key === 'Escape') setSel(new Set())
      if (e.key === 'Enter') {
        const first = Math.min(...sel)
        usePlayer.getState().playTracks(ids, first, context)
      }
      if (e.key === 'Delete' && playlistId) useUser.getState().removeFromPlaylist(playlistId, [...sel])
      if (e.key === 'a' && e.ctrlKey) {
        e.preventDefault()
        setSel(new Set(tracks.map((_, i) => i)))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sel, ids, context, playlistId, tracks])

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      const el = e.target as HTMLElement
      if (!listRef.current?.contains(el) && !el.closest('.ctx-menu')) setSel(new Set())
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [])

  const onRowClick = useCallback(
    (i: number, e: React.MouseEvent) => {
      setSel((prev) => {
        if (e.shiftKey && anchor.current >= 0) {
          const [a, b] = [Math.min(anchor.current, i), Math.max(anchor.current, i)]
          const n = new Set(e.ctrlKey ? prev : [])
          for (let k = a; k <= b; k++) n.add(k)
          return n
        }
        anchor.current = i
        if (e.ctrlKey) {
          const n = new Set(prev)
          if (n.has(i)) n.delete(i)
          else n.add(i)
          return n
        }
        return new Set([i])
      })
    },
    []
  )

  const play = useCallback(
    (i: number) => {
      const p = usePlayer.getState()
      if (ids[i] === p.queue[p.index] && p.context?.type === context.type && p.context?.id === context.id) {
        p.toggle()
        return
      }
      p.playTracks(ids, i, context)
    },
    [ids, context]
  )

  const onMenu = useCallback(
    (i: number, e: React.MouseEvent) => {
      e.preventDefault()
      let s = sel
      if (!sel.has(i)) {
        s = new Set([i])
        setSel(s)
        anchor.current = i
      }
      const idx = [...s].sort((a, b) => a - b)
      useUi.getState().openMenu(
        e.clientX,
        e.clientY,
        trackMenu(
          idx.map((k) => tracks[k]),
          { context, listIds: ids, playlistId, playlistIndexes: playlistId ? idx : undefined }
        )
      )
    },
    [sel, tracks, ids, context, playlistId]
  )

  const onDragStart = useCallback(
    (i: number, e: React.DragEvent) => {
      const idx = sel.has(i) ? [...sel].sort((a, b) => a - b) : [i]
      const dragIds = idx.map((k) => ids[k])
      setDragTracks(e, dragIds, dragIds.length > 1 ? nTracks(dragIds.length) : tracks[i].title)
      if (playlistId && idx.length === 1) e.dataTransfer.setData(MOVE_TYPE, String(i))
    },
    [sel, ids, tracks, playlistId]
  )

  if (!tracks.length) return <div className="empty-list">{emptyText}</div>

  const cols = [
    '44px',
    'minmax(200px, 4fr)',
    showAlbum ? 'minmax(120px, 2.6fr)' : null,
    extra ? 'minmax(90px, 1.2fr)' : null,
    '44px',
    '64px',
    '40px'
  ]
    .filter(Boolean)
    .join(' ')

  const sortHead = (key: SortKey, label: React.ReactNode, cls = ''): React.JSX.Element => (
    <button
      className={`th ${cls} ${sort?.key === key ? 'sorted' : ''}`}
      disabled={!onSort}
      onClick={() => onSort?.({ key, dir: sort?.key === key ? ((-sort.dir) as 1 | -1) : 1 })}
    >
      {label}
      {onSort && sort?.key === key && (sort.dir === 1 ? <ChevronUp size={13} /> : <ChevronDown size={13} />)}
      {onSort && sort?.key !== key && <ArrowUpDown size={11} className="sort-hint" />}
    </button>
  )

  let lastDisc: number | null = null
  const multiDisc = discHeaders && new Set(tracks.map((t) => t.discNo ?? 1)).size > 1

  return (
    <div className="tracklist" ref={listRef} style={{ '--cols': cols } as React.CSSProperties}>
      {header && (
        <div className="tl-head">
          <span className="th center">#</span>
          {sortHead('title', 'Название')}
          {showAlbum && sortHead('album', 'Альбом')}
          {extra === 'plays' && sortHead('plays', 'Прослушано')}
          {extra === 'added' && sortHead('added', 'Добавлен')}
          {extra === 'liked' && <span className="th">Добавлен</span>}
          {extra === 'played' && <span className="th">Когда</span>}
          <span />
          {sortHead('duration', <Clock3 size={14} />, 'right')}
          <span />
        </div>
      )}
      <div className="tl-body">
        {tracks.map((t, i) => {
          const disc = t.discNo ?? 1
          const showDisc = multiDisc && disc !== lastDisc
          lastDisc = disc
          let extraText: string | null = null
          if (extra === 'plays') extraText = String(stats?.[t.id]?.plays ?? 0)
          else if (extra === 'added') extraText = timeAgo(t.addedAt)
          else if ((extra === 'liked' || extra === 'played') && stamps?.[i]) extraText = timeAgo(stamps[i])
          return (
            <div key={`${t.id}:${i}`} className="tl-group">
              {showDisc && (
                <div className="disc-head">
                  <Disc3 size={16} /> Диск {disc}
                </div>
              )}
              {dropAt === i && <div className="drop-line" />}
              <Row
                t={t}
                i={i}
                num={numbering === 'trackNo' ? t.trackNo ?? i + 1 : i + 1}
                current={t.id === currentId}
                playing={playing}
                selected={sel.has(i)}
                showCover={showCover}
                showAlbum={showAlbum}
                extraText={extra ? extraText ?? '' : null}
                onClick={onRowClick}
                onPlay={play}
                onMenu={onMenu}
                onDragStart={onDragStart}
                onDragOver={
                  playlistId
                    ? (e) => {
                        if (!e.dataTransfer.types.includes(MOVE_TYPE)) return
                        e.preventDefault()
                        const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                        setDropAt(e.clientY < r.top + r.height / 2 ? i : i + 1)
                      }
                    : undefined
                }
                onDrop={
                  playlistId
                    ? (e) => {
                        const from = e.dataTransfer.getData(MOVE_TYPE)
                        if (from !== '' && dropAt !== null) useUser.getState().movePlaylistTrack(playlistId, parseInt(from, 10), dropAt)
                        setDropAt(null)
                      }
                    : undefined
                }
                onDragEnd={() => setDropAt(null)}
              />
              {dropAt === tracks.length && i === tracks.length - 1 && <div className="drop-line" />}
            </div>
          )
        })}
      </div>
    </div>
  )
}

interface RowProps {
  t: Track
  i: number
  num: number
  current: boolean
  playing: boolean
  selected: boolean
  showCover: boolean
  showAlbum: boolean
  extraText: string | null
  onClick: (i: number, e: React.MouseEvent) => void
  onPlay: (i: number) => void
  onMenu: (i: number, e: React.MouseEvent) => void
  onDragStart: (i: number, e: React.DragEvent) => void
  onDragOver?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
  onDragEnd: () => void
}

const Row = memo(function Row({
  t,
  i,
  num,
  current,
  playing,
  selected,
  showCover,
  showAlbum,
  extraText,
  onClick,
  onPlay,
  onMenu,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd
}: RowProps): React.JSX.Element {
  return (
    <div
      className={`tl-row ${current ? 'current' : ''} ${selected ? 'selected' : ''}`}
      onClick={(e) => onClick(i, e)}
      onDoubleClick={() => onPlay(i)}
      onContextMenu={(e) => onMenu(i, e)}
      draggable
      onDragStart={(e) => onDragStart(i, e)}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <div className="td num">
        {current && playing ? (
          <span className="eq-anim">
            <i />
            <i />
            <i />
          </span>
        ) : (
          <span className="n">{num}</span>
        )}
        <button
          className="row-play"
          onClick={(e) => {
            e.stopPropagation()
            onPlay(i)
          }}
        >
          <Play size={15} fill="currentColor" />
        </button>
      </div>
      <div className="td title-cell">
        {showCover && <Cover id={t.coverId} small size={40} />}
        <div className="title-meta">
          <span className="t-title" title={t.title}>
            {t.title}
            {t.lossless && <em className="q-badge">{t.container === 'FLAC' ? 'FLAC' : 'HQ'}</em>}
          </span>
          <span className="t-artist">
            <ArtistLinks track={t} />
          </span>
        </div>
      </div>
      {showAlbum && (
        <div className="td dim ellipsis">
          <button
            className="link"
            onClick={(e) => {
              e.stopPropagation()
              useUi.getState().navigate({ name: 'album', id: t.albumId })
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            {t.album}
          </button>
        </div>
      )}
      {extraText !== null && <div className="td dim ellipsis">{extraText}</div>}
      <div className="td like-cell">
        <LikeButton id={t.id} size={16} />
      </div>
      <div className="td dim right tabular">{fmtTime(t.duration)}</div>
      <div className="td">
        <button
          className="icon-btn sm more"
          onClick={(e) => {
            e.stopPropagation()
            onMenu(i, e)
          }}
        >
          <Ellipsis size={17} />
        </button>
      </div>
    </div>
  )
})
