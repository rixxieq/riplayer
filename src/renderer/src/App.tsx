import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { engine } from './audio/engine'
import { useLibrary } from './store/library'
import { usePlayer } from './store/player'
import { useUser } from './store/user'
import { routeKeyOf, useUi } from './store/ui'
import { startPersistence, saveNow } from './store/persist'
import { initUpdates } from './store/update'
import { useCurrentTrack } from './lib/hooks'
import { rgbString, toAccent } from './lib/color'
import { TitleBar } from './components/TitleBar'
import { Sidebar } from './components/Sidebar'
import { PlayerBar } from './components/PlayerBar'
import { ContextMenu } from './components/ContextMenu'
import { QueuePanel } from './components/QueuePanel'
import { LyricsView } from './components/Lyrics'
import { Equalizer } from './components/Equalizer'
import { NowPlaying } from './components/NowPlaying'
import { MiniPlayer } from './components/MiniPlayer'
import { Modals, Toasts } from './components/Overlays'
import { HomeView } from './views/Home'
import { SearchView } from './views/Search'
import { AlbumView } from './views/Album'
import { ArtistView } from './views/Artist'
import { AlbumsView, ArtistsView, LikedView, PlaylistView, TracksView } from './views/Lists'
import { HistoryView } from './views/History'
import { SettingsView } from './views/Settings'

async function boot(): Promise<void> {
  const [state, snap, win] = await Promise.all([window.rip.loadState(), window.rip.getLibrary(), window.rip.getWindowState()])
  useLibrary.getState().setSnapshot(snap)
  useUser.getState().hydrate(state)
  useUi.getState().setWin(win)
  engine.crossfade = state.settings.crossfade
  engine.gapless = state.settings.gapless
  engine.setNormalize(state.settings.normalize)
  engine.setEq(state.eq)
  if (state.settings.outputDevice !== 'default') void engine.setOutputDevice(state.settings.outputDevice)
  usePlayer.getState().hydrate(state)
  window.rip.onLibrary((s) => useLibrary.getState().setSnapshot(s))
  window.rip.onProgress((p) => useLibrary.getState().setProgress(p))
  window.rip.onWindowState((w) => useUi.getState().setWin(w))
  void window.rip.getProgress().then((p) => useLibrary.getState().setProgress(p))
  startPersistence()
  initUpdates()
}

function useKeyboard(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const el = e.target instanceof Element ? e.target : document.body
      const typing = el.closest('input[type="text"], input:not([type]), textarea, select, [contenteditable]')
      const ui = useUi.getState()
      const p = usePlayer.getState()
      if ((e.ctrlKey && (e.key === 'k' || e.key === 'K' || e.key === 'f' || e.key === 'F' || e.code === 'KeyK' || e.code === 'KeyF'))) {
        e.preventDefault()
        if (ui.route.name !== 'search') ui.navigate({ name: 'search' })
        window.setTimeout(() => window.dispatchEvent(new Event('rip:focus-search')), 0)
        return
      }
      if (e.ctrlKey && e.code === 'KeyM') {
        e.preventDefault()
        window.rip.setMini(!ui.mini)
        return
      }
      if (e.ctrlKey && e.code === 'Comma') {
        e.preventDefault()
        ui.navigate({ name: 'settings' })
        return
      }
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault()
        ui.goBack()
        return
      }
      if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault()
        ui.goForward()
        return
      }
      if (typing) return
      if (ui.modal || ui.menu) return
      switch (e.code) {
        case 'Space':
          e.preventDefault()
          p.toggle()
          return
        case 'ArrowRight':
          e.preventDefault()
          if (e.ctrlKey) p.next()
          else p.seekBy(e.shiftKey ? 30 : 5)
          return
        case 'ArrowLeft':
          e.preventDefault()
          if (e.ctrlKey) p.prev()
          else p.seekBy(e.shiftKey ? -30 : -5)
          return
        case 'ArrowUp':
          if (e.ctrlKey) {
            e.preventDefault()
            p.setVolume(p.volume + 0.05)
          }
          return
        case 'ArrowDown':
          if (e.ctrlKey) {
            e.preventDefault()
            p.setVolume(p.volume - 0.05)
          }
          return
        case 'F11':
          e.preventDefault()
          if (ui.fullscreen) window.rip.setFullscreen(false)
          else {
            if (!ui.nowPlaying) ui.setNowPlaying(true)
            window.rip.setFullscreen(true)
          }
          return
        case 'Escape':
          if (ui.eqOpen) ui.setEqOpen(false)
          else if (ui.fullscreen) window.rip.setFullscreen(false)
          else if (ui.nowPlaying) ui.setNowPlaying(false)
          else if (ui.panel) ui.setPanel(null)
          return
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return
      switch (e.code) {
        case 'KeyM':
          p.toggleMute()
          break
        case 'KeyS':
          p.toggleShuffle()
          ui.toast(usePlayer.getState().shuffle ? 'Перемешивание включено' : 'Перемешивание выключено')
          break
        case 'KeyR': {
          p.cycleRepeat()
          const r = usePlayer.getState().repeat
          ui.toast(r === 'one' ? 'Повтор трека' : r === 'all' ? 'Повтор очереди' : 'Повтор выключен')
          break
        }
        case 'KeyL': {
          const id = p.queue[p.index]
          if (id) ui.toast(useUser.getState().toggleLike(id) ? 'Добавлено в любимые' : 'Удалено из любимых', 'success')
          break
        }
        case 'KeyQ':
          ui.togglePanel('queue')
          break
        case 'KeyY':
          ui.togglePanel('lyrics')
          break
        case 'KeyE':
          ui.setEqOpen(!ui.eqOpen)
          break
        case 'KeyF':
          ui.setNowPlaying(!ui.nowPlaying)
          break
        case 'Slash':
          if (e.shiftKey) ui.setModal({ type: 'shortcuts' })
          break
      }
    }
    window.addEventListener('keydown', onKey)
    const onMouse = (e: MouseEvent): void => {
      if (e.button === 3) useUi.getState().goBack()
      if (e.button === 4) useUi.getState().goForward()
    }
    window.addEventListener('mouseup', onMouse)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mouseup', onMouse)
    }
  }, [])
}

function useAccent(): void {
  const t = useCurrentTrack()
  const mode = useUser((s) => s.settings.accentMode)
  const fixed = useUser((s) => s.settings.accentColor)
  const reduce = useUser((s) => s.settings.reduceMotion)
  useEffect(() => {
    const accent = mode === 'fixed' ? fixed : toAccent(t?.color)
    const root = document.documentElement
    root.style.setProperty('--accent', accent)
    root.style.setProperty('--accent-rgb', rgbString(accent))
    root.style.setProperty('--np-tint', t?.color ?? '#3b2a63')
    root.classList.toggle('reduce-motion', reduce)
  }, [t?.color, mode, fixed, reduce])
}

function useEngineSettings(): void {
  const eq = useUser((s) => s.eq)
  const normalize = useUser((s) => s.settings.normalize)
  const crossfade = useUser((s) => s.settings.crossfade)
  const gapless = useUser((s) => s.settings.gapless)
  useEffect(() => engine.setEq(eq), [eq])
  useEffect(() => engine.setNormalize(normalize), [normalize])
  useEffect(() => {
    engine.crossfade = crossfade
    engine.gapless = gapless
  }, [crossfade, gapless])
}

function RightPanel(): React.JSX.Element | null {
  const panel = useUi((s) => s.panel)
  const t = useCurrentTrack()
  if (!panel) return null
  return (
    <aside className="right-panel">
      <div className="rp-head">
        <div className="rp-tabs">
          <button className={`chip ${panel === 'queue' ? 'on' : ''}`} onClick={() => useUi.getState().setPanel('queue')}>
            Очередь
          </button>
          <button className={`chip ${panel === 'lyrics' ? 'on' : ''}`} onClick={() => useUi.getState().setPanel('lyrics')}>
            Текст
          </button>
        </div>
        <button className="icon-btn sm" onClick={() => useUi.getState().setPanel(null)}>
          <X size={17} />
        </button>
      </div>
      <div className="rp-body">{panel === 'queue' ? <QueuePanel /> : <LyricsView track={t} />}</div>
    </aside>
  )
}

function Content(): React.JSX.Element {
  const route = useUi((s) => s.route)
  const ref = useRef<HTMLDivElement>(null)
  const key = routeKeyOf(route)
  // remember scroll per route so "back" returns to the same place
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.scrollTop = useUi.getState().scrollMemo[key] ?? 0
    const root = document.documentElement
    const onScroll = (): void => {
      useUi.getState().scrollMemo[key] = el.scrollTop
      root.style.setProperty('--tb-opacity', String(Math.min(1, el.scrollTop / 140)))
    }
    onScroll()
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [key])
  let view: React.JSX.Element
  switch (route.name) {
    case 'home':
      view = <HomeView />
      break
    case 'search':
      view = <SearchView />
      break
    case 'artists':
      view = <ArtistsView />
      break
    case 'artist':
      view = <ArtistView id={route.id!} />
      break
    case 'albums':
      view = <AlbumsView />
      break
    case 'album':
      view = <AlbumView id={route.id!} />
      break
    case 'tracks':
      view = <TracksView />
      break
    case 'liked':
      view = <LikedView />
      break
    case 'playlist':
      view = <PlaylistView id={route.id!} />
      break
    case 'history':
      view = <HistoryView />
      break
    case 'settings':
      view = <SettingsView />
      break
  }
  return (
    <main className="content" ref={ref}>
      <div className="view-anim" key={key}>
        {view}
      </div>
    </main>
  )
}

export default function App(): React.JSX.Element {
  const ready = useLibrary((s) => s.ready)
  const hydrated = useUser((s) => s.hydrated)
  const mini = useUi((s) => s.mini)
  useKeyboard()
  useAccent()
  useEngineSettings()

  useEffect(() => {
    void boot()
    return () => saveNow()
  }, [])

  if (!ready || !hydrated)
    return (
      <div className="splash drag">
        <div className="splash-logo" />
      </div>
    )

  if (mini)
    return (
      <>
        <MiniPlayer />
        <Toasts />
      </>
    )

  return (
    <div className="app">
      <div className="ambient" />
      <Sidebar />
      <div className="main-col">
        <TitleBar />
        <div className="main-row">
          <Content />
          <RightPanel />
        </div>
      </div>
      <PlayerBar />
      <NowPlaying />
      <Equalizer />
      <ContextMenu />
      <Modals />
      <Toasts />
    </div>
  )
}
