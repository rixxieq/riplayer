import { useEffect, useRef } from 'react'
import { ArrowDownToLine, ChevronLeft, ChevronRight, Copy, Minus, PictureInPicture2, Search, Square, X } from 'lucide-react'
import { useUi } from '../store/ui'
import { useUpdate } from '../store/update'
import { saveNow } from '../store/persist'

/** shown once an update has been downloaded (or, in the portable build, once one exists) */
function UpdateButton(): React.JSX.Element | null {
  const s = useUpdate((st) => st.status)
  if (!s || (s.state !== 'ready' && s.state !== 'available')) return null
  const ready = s.state === 'ready'
  return (
    <button
      className="update-btn no-drag"
      title={ready ? `Версия ${s.version} скачана. Плеер перезапустится, очередь и позиция сохранятся.` : `Вышла версия ${s.version}: открыть страницу загрузки`}
      onClick={() => {
        if (ready) {
          saveNow()
          window.setTimeout(() => window.rip.installUpdate(), 300)
        } else if (s.url) void window.rip.openExternal(s.url)
      }}
    >
      <ArrowDownToLine size={15} />
      {ready ? 'Обновить' : `Доступна ${s.version}`}
    </button>
  )
}

export function WindowControls(): React.JSX.Element {
  const maximized = useUi((s) => s.maximized)
  return (
    <div className="win-controls no-drag">
      <button className="win-btn" onClick={() => window.rip.setMini(true)} title="Мини-плеер (Ctrl+M)">
        <PictureInPicture2 size={15} />
      </button>
      <button className="win-btn" onClick={() => window.rip.minimize()} title="Свернуть">
        <Minus size={16} />
      </button>
      <button className="win-btn" onClick={() => window.rip.toggleMaximize()} title={maximized ? 'Восстановить' : 'Развернуть'}>
        {maximized ? <Copy size={13} style={{ transform: 'scaleX(-1)' }} /> : <Square size={13} />}
      </button>
      <button className="win-btn close" onClick={() => window.rip.close()} title="Закрыть">
        <X size={17} />
      </button>
    </div>
  )
}

export function TitleBar(): React.JSX.Element {
  const back = useUi((s) => s.back.length)
  const fwd = useUi((s) => s.forward.length)
  const route = useUi((s) => s.route)
  const query = useUi((s) => s.query)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const focus = (): void => {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
    window.addEventListener('rip:focus-search', focus)
    return () => window.removeEventListener('rip:focus-search', focus)
  }, [])

  const onChange = (v: string): void => {
    const ui = useUi.getState()
    ui.setQuery(v)
    if (ui.route.name !== 'search') ui.navigate({ name: 'search' })
  }

  return (
    <header className="titlebar drag">
      <div className="nav-btns no-drag">
        <button className="icon-btn" disabled={!back} onClick={() => useUi.getState().goBack()} title="Назад (Alt+←)">
          <ChevronLeft size={20} />
        </button>
        <button className="icon-btn" disabled={!fwd} onClick={() => useUi.getState().goForward()} title="Вперёд (Alt+→)">
          <ChevronRight size={20} />
        </button>
      </div>
      <div className={`search-box no-drag ${route.name === 'search' ? 'active' : ''}`}>
        <Search size={16} />
        <input
          ref={inputRef}
          value={query}
          placeholder="Треки, альбомы, исполнители…"
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => {
            const ui = useUi.getState()
            if (ui.route.name !== 'search') ui.navigate({ name: 'search' })
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              if (query) onChange('')
              else inputRef.current?.blur()
            }
          }}
        />
        {query && (
          <button className="clear" onClick={() => onChange('')}>
            <X size={14} />
          </button>
        )}
        <kbd>Ctrl K</kbd>
      </div>
      <div className="titlebar-spacer" />
      <UpdateButton />
      <WindowControls />
    </header>
  )
}
