import { Ellipsis, Pause, Play, Shuffle } from 'lucide-react'
import { toTint } from '../lib/color'
import { usePlayer } from '../store/player'
import type { PlayContext } from '../../../shared/types'
import { useUi, type MenuItem } from '../store/ui'

interface HeroProps {
  art: React.ReactNode
  kicker: string
  title: string
  meta?: React.ReactNode
  color?: string | null
  round?: boolean
  children?: React.ReactNode
}

export function Hero({ art, kicker, title, meta, color, round, children }: HeroProps): React.JSX.Element {
  const tint = toTint(color)
  const size = title.length > 40 ? 'xs' : title.length > 24 ? 'sm' : ''
  return (
    <div className="hero" style={{ '--tint': tint } as React.CSSProperties}>
      <div className="hero-bg" />
      <div className={`hero-art ${round ? 'round' : ''}`}>{art}</div>
      <div className="hero-text">
        <span className="kicker">{kicker}</span>
        <h1 className={size} title={title}>
          {title}
        </h1>
        {meta && <div className="hero-meta">{meta}</div>}
        {children}
      </div>
    </div>
  )
}

interface ActionsProps {
  ids: string[]
  context: PlayContext
  menu?: () => MenuItem[]
  children?: React.ReactNode
}

export function PlayActions({ ids, context, menu, children }: ActionsProps): React.JSX.Element {
  const ctx = usePlayer((s) => s.context)
  const playing = usePlayer((s) => s.isPlaying)
  const active = ctx?.type === context.type && ctx?.id === context.id
  return (
    <div className="page-actions">
      <button
        className="big-play"
        disabled={!ids.length}
        onClick={() => {
          if (active) usePlayer.getState().toggle()
          else usePlayer.getState().playTracks(ids, 0, context, { shuffle: false })
        }}
        title={active && playing ? 'Пауза' : 'Слушать'}
      >
        {active && playing ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" style={{ marginLeft: 3 }} />}
      </button>
      <button
        className="icon-btn lg"
        disabled={!ids.length}
        title="Перемешать"
        onClick={() => usePlayer.getState().playTracks(ids, 0, context, { shuffle: true })}
      >
        <Shuffle size={24} />
      </button>
      {children}
      {menu && (
        <button
          className="icon-btn lg"
          title="Ещё"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            useUi.getState().openMenu(r.left, r.bottom + 6, menu())
          }}
        >
          <Ellipsis size={26} />
        </button>
      )}
    </div>
  )
}
