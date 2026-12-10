import { useState } from 'react'
import { AudioLines, Clock3, Disc3, Heart, House, Library, ListMusic, Plus, Search, Settings, Users } from 'lucide-react'
import { useUi, type RouteName } from '../store/ui'
import { useUser } from '../store/user'
import { useLibrary, resolveTracks } from '../store/library'
import { usePlayer } from '../store/player'
import { addToPlaylist, playCollection, playlistMenu, promptNewPlaylist, readDragTracks, DND_TYPE } from '../lib/actions'
import { Mosaic } from './Cover'
import { nTracks } from '../lib/format'

const NAV: { name: RouteName; label: string; icon: React.ReactNode }[] = [
  { name: 'home', label: 'Главная', icon: <House size={19} /> },
  { name: 'search', label: 'Поиск', icon: <Search size={19} /> },
  { name: 'artists', label: 'Исполнители', icon: <Users size={19} /> },
  { name: 'albums', label: 'Альбомы', icon: <Disc3 size={19} /> },
  { name: 'tracks', label: 'Все треки', icon: <Library size={19} /> },
  { name: 'liked', label: 'Любимые', icon: <Heart size={19} /> },
  { name: 'history', label: 'История', icon: <Clock3 size={19} /> }
]

export function Sidebar(): React.JSX.Element {
  const route = useUi((s) => s.route)
  const playlists = useUser((s) => s.playlists)
  const likes = useUser((s) => s.likes)
  const progress = useLibrary((s) => s.progress)
  const ctx = usePlayer((s) => s.context)
  const playing = usePlayer((s) => s.isPlaying)
  const byId = useLibrary((s) => s.byId)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const nav = useUi.getState().navigate

  const likedCount = Object.keys(likes).filter((id) => byId[id]).length

  return (
    <aside className="sidebar">
      <div className="logo drag">
        <div className="logo-mark">
          <AudioLines size={18} />
        </div>
        <span>riplayer</span>
      </div>
      <nav className="nav">
        {NAV.map((n) => (
          <button
            key={n.name}
            className={`nav-item ${route.name === n.name || (n.name === 'artists' && route.name === 'artist') || (n.name === 'albums' && route.name === 'album') ? 'active' : ''}`}
            onClick={() => {
              nav({ name: n.name })
              if (n.name === 'search') window.setTimeout(() => window.dispatchEvent(new Event('rip:focus-search')), 0)
            }}
            onDoubleClick={n.name === 'tracks' || n.name === 'liked' ? () => playCollection(n.name as 'tracks' | 'liked') : undefined}
            title={n.name === 'tracks' || n.name === 'liked' ? 'Двойной щелчок — слушать' : undefined}
            onDragOver={n.name === 'liked' ? (e) => e.dataTransfer.types.includes(DND_TYPE) && (e.preventDefault(), setDropTarget('liked')) : undefined}
            onDragLeave={() => setDropTarget(null)}
            onDrop={
              n.name === 'liked'
                ? (e) => {
                    setDropTarget(null)
                    const ids = readDragTracks(e)
                    if (ids) {
                      useUser.getState().setLiked(ids, true)
                      useUi.getState().toast(`В любимые: ${nTracks(ids.length)}`, 'success')
                    }
                  }
                : undefined
            }
            data-drop={dropTarget === 'liked' && n.name === 'liked' ? 'true' : undefined}
          >
            {n.icon}
            <span>{n.label}</span>
            {n.name === 'liked' && likedCount > 0 && <em className="nav-count">{likedCount}</em>}
          </button>
        ))}
      </nav>

      <div className="sidebar-section">
        <div className="section-head">
          <span>Плейлисты</span>
          <button className="icon-btn sm" title="Новый плейлист" onClick={() => promptNewPlaylist([], true)}>
            <Plus size={16} />
          </button>
        </div>
        <div className="playlist-list">
          {playlists.length === 0 && (
            <button className="empty-playlists" onClick={() => promptNewPlaylist([], true)}>
              <ListMusic size={18} />
              <span>Создайте первый плейлист — или перетащите сюда треки</span>
            </button>
          )}
          {playlists.map((p) => {
            const tracks = resolveTracks(p.trackIds)
            const active = route.name === 'playlist' && route.id === p.id
            const isCtx = ctx?.type === 'playlist' && ctx.id === p.id
            return (
              <button
                key={p.id}
                className={`pl-item ${active ? 'active' : ''} ${dropTarget === p.id ? 'drop' : ''}`}
                onClick={() => nav({ name: 'playlist', id: p.id })}
                onDoubleClick={() => playCollection({ playlistId: p.id })}
                title="Двойной щелчок — слушать"
                onContextMenu={(e) => {
                  e.preventDefault()
                  useUi.getState().openMenu(e.clientX, e.clientY, playlistMenu(p))
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes(DND_TYPE)) {
                    e.preventDefault()
                    setDropTarget(p.id)
                  }
                }}
                onDragLeave={() => setDropTarget(null)}
                onDrop={(e) => {
                  setDropTarget(null)
                  const ids = readDragTracks(e)
                  if (ids) addToPlaylist(p, ids)
                }}
              >
                <Mosaic ids={tracks.slice(0, 12).map((t) => t.coverId)} size={38} />
                <div className="pl-meta">
                  <span className={`pl-name ${isCtx ? 'accent' : ''}`}>{p.name}</span>
                  <span className="pl-sub">{nTracks(tracks.length)}</span>
                </div>
                {isCtx && playing && <span className="eq-mini"><i /><i /><i /></span>}
              </button>
            )
          })}
        </div>
      </div>

      {progress.phase !== 'idle' && (
        <div className="scan-status">
          <div className="scan-text">
            {progress.phase === 'listing' && 'Поиск файлов…'}
            {progress.phase === 'parsing' && `Чтение тегов ${progress.done}/${progress.total}`}
            {progress.phase === 'building' && 'Обновление библиотеки…'}
          </div>
          <div className="scan-bar">
            <div style={{ width: progress.total ? `${(progress.done / progress.total) * 100}%` : '30%' }} className={progress.total ? '' : 'indeterminate'} />
          </div>
        </div>
      )}

      <button className={`nav-item settings-item ${route.name === 'settings' ? 'active' : ''}`} onClick={() => nav({ name: 'settings' })}>
        <Settings size={19} />
        <span>Настройки</span>
      </button>
    </aside>
  )
}
