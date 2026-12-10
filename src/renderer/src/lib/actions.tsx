import {
  Disc3,
  FolderOpen,
  Heart,
  Info,
  ListEnd,
  ListPlus,
  ListStart,
  Pencil,
  Play,
  Plus,
  Shuffle,
  Trash,
  User,
  X
} from 'lucide-react'
import type { Album, Artist, PlayContext, Playlist, Track } from '../../../shared/types'
import { resolveTracks, useLibrary } from '../store/library'
import { usePlayer } from '../store/player'
import { useUi, type MenuItem } from '../store/ui'
import { useUser } from '../store/user'
import { nTracks } from './format'

const I = 15

export function promptNewPlaylist(trackIds: string[] = [], navigate = false): void {
  const n = useUser.getState().playlists.length + 1
  useUi.getState().setModal({
    type: 'prompt',
    title: 'Новый плейлист',
    label: 'Название',
    value: `Мой плейлист #${n}`,
    confirm: 'Создать',
    onSubmit: (name) => {
      const p = useUser.getState().createPlaylist(name.trim() || `Мой плейлист #${n}`, trackIds)
      useUi.getState().toast(trackIds.length ? `Плейлист «${p.name}» создан · ${nTracks(trackIds.length)}` : `Плейлист «${p.name}» создан`, 'success')
      if (navigate) useUi.getState().navigate({ name: 'playlist', id: p.id })
    }
  })
}

export function addToPlaylist(pl: Playlist, ids: string[]): void {
  const added = useUser.getState().addToPlaylist(pl.id, ids)
  useUi
    .getState()
    .toast(added ? `Добавлено в «${pl.name}»: ${nTracks(added)}` : `Уже есть в «${pl.name}»`, added ? 'success' : 'info')
}

function playlistSubmenu(ids: string[]): MenuItem[] {
  const pls = useUser.getState().playlists
  return [
    { label: 'Новый плейлист…', icon: <Plus size={I} />, onClick: () => promptNewPlaylist(ids) },
    ...(pls.length ? [{ separator: true } as MenuItem] : []),
    ...pls.map((p) => ({ label: p.name, onClick: () => addToPlaylist(p, ids) }))
  ]
}

function queueItems(ids: string[]): MenuItem[] {
  const p = usePlayer.getState()
  const ui = useUi.getState()
  return [
    {
      label: 'Воспроизвести далее',
      icon: <ListStart size={I} />,
      onClick: () => {
        p.playNext(ids)
        ui.toast(ids.length > 1 ? `${nTracks(ids.length)} — далее в очереди` : 'Будет воспроизведён следующим')
      }
    },
    {
      label: 'Добавить в очередь',
      icon: <ListEnd size={I} />,
      onClick: () => {
        p.addToQueue(ids)
        ui.toast(ids.length > 1 ? `В очередь добавлено: ${nTracks(ids.length)}` : 'Добавлено в очередь')
      }
    }
  ]
}

export interface TrackMenuOpts {
  context?: PlayContext | null
  /** all ids of the list the tracks come from, used for "play" */
  listIds?: string[]
  playlistId?: string
  playlistIndexes?: number[]
  queueIndexes?: number[]
}

export function trackMenu(tracks: Track[], opts: TrackMenuOpts = {}): MenuItem[] {
  const ids = tracks.map((t) => t.id)
  const ui = useUi.getState()
  const user = useUser.getState()
  const allLiked = ids.every((id) => id in user.likes)
  const single = tracks.length === 1 ? tracks[0] : null
  const items: MenuItem[] = [
    {
      label: single ? 'Воспроизвести' : `Воспроизвести (${tracks.length})`,
      icon: <Play size={I} />,
      onClick: () => {
        if (single && opts.listIds) {
          usePlayer.getState().playTracks(opts.listIds, Math.max(0, opts.listIds.indexOf(single.id)), opts.context ?? null)
        } else usePlayer.getState().playTracks(ids, 0, opts.context ?? null)
      }
    },
    ...queueItems(ids),
    { separator: true },
    {
      label: allLiked ? 'Убрать из любимых' : 'Добавить в любимые',
      icon: <Heart size={I} fill={allLiked ? 'currentColor' : 'none'} />,
      onClick: () => {
        user.setLiked(ids, !allLiked)
        ui.toast(allLiked ? 'Удалено из любимых' : 'Добавлено в любимые', 'success')
      }
    },
    { label: 'Добавить в плейлист', icon: <ListPlus size={I} />, submenu: playlistSubmenu(ids) }
  ]
  if (opts.playlistId && opts.playlistIndexes?.length) {
    const pid = opts.playlistId
    const idx = opts.playlistIndexes
    items.push({
      label: 'Убрать из плейлиста',
      icon: <X size={I} />,
      onClick: () => useUser.getState().removeFromPlaylist(pid, idx)
    })
  }
  if (opts.queueIndexes?.length) {
    const qi = opts.queueIndexes
    items.push({ label: 'Убрать из очереди', icon: <X size={I} />, onClick: () => usePlayer.getState().removeAt(qi) })
  }
  if (single) {
    const lib = useLibrary.getState()
    const artists = single.artists
      .map((n) => lib.artistByName[n.toLowerCase()])
      .filter((a, i, arr): a is Artist => !!a && arr.indexOf(a) === i)
    if (!artists.some((a) => a.id === single.artistId) && lib.artistById[single.artistId]) artists.unshift(lib.artistById[single.artistId])
    items.push({ separator: true })
    if (artists.length === 1) {
      items.push({ label: 'К исполнителю', icon: <User size={I} />, onClick: () => ui.navigate({ name: 'artist', id: artists[0].id }) })
    } else if (artists.length > 1) {
      items.push({
        label: 'К исполнителю',
        icon: <User size={I} />,
        submenu: artists.map((a) => ({ label: a.name, onClick: () => ui.navigate({ name: 'artist', id: a.id }) }))
      })
    }
    items.push({ label: 'К альбому', icon: <Disc3 size={I} />, onClick: () => ui.navigate({ name: 'album', id: single.albumId }) })
    items.push({ separator: true })
    items.push({ label: 'Показать в проводнике', icon: <FolderOpen size={I} />, onClick: () => void window.rip.showTrack(single.id) })
    items.push({ label: 'Сведения о файле', icon: <Info size={I} />, onClick: () => ui.setModal({ type: 'trackInfo', trackId: single.id }) })
  }
  return items
}

export function albumMenu(a: Album): MenuItem[] {
  const ui = useUi.getState()
  const ctx: PlayContext = { type: 'album', id: a.id, label: a.title }
  return [
    { label: 'Воспроизвести', icon: <Play size={I} />, onClick: () => usePlayer.getState().playTracks(a.trackIds, 0, ctx, { shuffle: false }) },
    { label: 'Перемешать', icon: <Shuffle size={I} />, onClick: () => usePlayer.getState().playTracks(a.trackIds, 0, ctx, { shuffle: true }) },
    ...queueItems(a.trackIds),
    { separator: true },
    { label: 'Добавить в плейлист', icon: <ListPlus size={I} />, submenu: playlistSubmenu(a.trackIds) },
    { label: 'К исполнителю', icon: <User size={I} />, onClick: () => ui.navigate({ name: 'artist', id: a.artistId }) },
    {
      label: 'Показать в проводнике',
      icon: <FolderOpen size={I} />,
      onClick: () => a.trackIds[0] && void window.rip.showTrack(a.trackIds[0])
    }
  ]
}

export function artistMenu(a: Artist): MenuItem[] {
  const ctx: PlayContext = { type: 'artist', id: a.id, label: a.name }
  return [
    { label: 'Воспроизвести всё', icon: <Play size={I} />, onClick: () => usePlayer.getState().playTracks(a.trackIds, 0, ctx, { shuffle: false }) },
    { label: 'Перемешать', icon: <Shuffle size={I} />, onClick: () => usePlayer.getState().playTracks(a.trackIds, 0, ctx, { shuffle: true }) },
    ...queueItems(a.trackIds),
    { separator: true },
    { label: 'Добавить в плейлист', icon: <ListPlus size={I} />, submenu: playlistSubmenu(a.trackIds) }
  ]
}

export function renamePlaylist(p: Playlist): void {
  useUi.getState().setModal({
    type: 'prompt',
    title: 'Переименовать плейлист',
    label: 'Название',
    value: p.name,
    confirm: 'Сохранить',
    onSubmit: (name) => name.trim() && useUser.getState().renamePlaylist(p.id, name.trim())
  })
}

export function deletePlaylist(p: Playlist): void {
  useUi.getState().setModal({
    type: 'confirm',
    title: 'Удалить плейлист?',
    text: `Плейлист «${p.name}» будет удалён. Сами треки останутся в библиотеке.`,
    confirm: 'Удалить',
    danger: true,
    onConfirm: () => {
      const ui = useUi.getState()
      if (ui.route.name === 'playlist' && ui.route.id === p.id) ui.navigate({ name: 'home' })
      useUser.getState().deletePlaylist(p.id)
      ui.toast(`Плейлист «${p.name}» удалён`)
    }
  })
}

export function playlistMenu(p: Playlist): MenuItem[] {
  const ctx: PlayContext = { type: 'playlist', id: p.id, label: p.name }
  const ids = resolveTracks(p.trackIds).map((t) => t.id)
  return [
    { label: 'Воспроизвести', icon: <Play size={I} />, disabled: !ids.length, onClick: () => usePlayer.getState().playTracks(ids, 0, ctx, { shuffle: false }) },
    { label: 'Перемешать', icon: <Shuffle size={I} />, disabled: !ids.length, onClick: () => usePlayer.getState().playTracks(ids, 0, ctx, { shuffle: true }) },
    ...queueItems(ids).map((x) => ({ ...x, disabled: !ids.length })),
    { separator: true },
    { label: 'Переименовать', icon: <Pencil size={I} />, onClick: () => renamePlaylist(p) },
    { label: 'Удалить', icon: <Trash size={I} />, danger: true, onClick: () => deletePlaylist(p) }
  ]
}

export const DND_TYPE = 'application/x-riplayer-tracks'

export function setDragTracks(e: React.DragEvent, ids: string[], label: string): void {
  e.dataTransfer.setData(DND_TYPE, JSON.stringify(ids))
  e.dataTransfer.effectAllowed = 'copyMove'
  const ghost = document.createElement('div')
  ghost.className = 'drag-ghost'
  ghost.textContent = label
  document.body.appendChild(ghost)
  e.dataTransfer.setDragImage(ghost, 12, 12)
  window.setTimeout(() => ghost.remove(), 0)
}

export function readDragTracks(e: React.DragEvent): string[] | null {
  const raw = e.dataTransfer.getData(DND_TYPE)
  if (!raw) return null
  try {
    return JSON.parse(raw) as string[]
  } catch {
    return null
  }
}

/**
 * Double-click on a library entry in the sidebar: play it with the current shuffle setting.
 * Repeat stays, except "repeat one" becomes "repeat all" so the whole collection plays.
 */
export function playCollection(kind: 'tracks' | 'liked' | { playlistId: string }): void {
  const lib = useLibrary.getState()
  let ids: string[]
  let ctx: PlayContext
  if (kind === 'tracks') {
    ids = lib.tracks.map((t) => t.id)
    ctx = { type: 'tracks', label: 'Все треки' }
  } else if (kind === 'liked') {
    ids = Object.entries(useUser.getState().likes)
      .filter(([id]) => lib.byId[id])
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id)
    ctx = { type: 'liked', label: 'Любимые треки' }
  } else {
    const pl = useUser.getState().playlists.find((p) => p.id === kind.playlistId)
    if (!pl) return
    ids = pl.trackIds.filter((id) => lib.byId[id])
    ctx = { type: 'playlist', id: pl.id, label: pl.name }
  }
  if (!ids.length) return
  const p = usePlayer.getState()
  if (p.repeat === 'one') usePlayer.setState({ repeat: 'all' })
  // shuffle on: start from a random track
  p.playTracks(ids, p.shuffle ? -1 : 0, ctx)
}
