import { useRef, useState } from 'react'
import { usePlayer } from '../store/player'
import { usePosition } from '../lib/hooks'
import { fmtTime } from '../lib/format'

interface Props {
  compact?: boolean
  showTimes?: boolean
  /** position updates per second */
  fps?: number
  /** time tooltip under the cursor (re-renders on every mouse move) */
  hoverTip?: boolean
}

export function SeekBar({ compact, showTimes = true, fps, hoverTip = true }: Props): React.JSX.Element {
  const duration = usePlayer((s) => s.duration)
  const hasTrack = usePlayer((s) => s.queue.length > 0)
  const pos = usePosition(fps ?? (compact ? 10 : 30))
  const ref = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const [hover, setHover] = useState<{ x: number; t: number } | null>(null)
  const [remaining, setRemaining] = useState(false)

  const frac = (clientX: number): number => {
    const r = ref.current!.getBoundingClientRect()
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width))
  }

  const shown = drag !== null ? drag * duration : pos
  const pct = duration ? Math.min(100, (shown / duration) * 100) : 0

  return (
    <div className={`seek ${compact ? 'compact' : ''}`}>
      {showTimes && <span className="time">{fmtTime(shown)}</span>}
      <div
        ref={ref}
        className={`seek-track ${drag !== null ? 'dragging' : ''} ${!hasTrack ? 'disabled' : ''}`}
        onPointerDown={(e) => {
          if (!duration) return
          ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
          setDrag(frac(e.clientX))
        }}
        onPointerMove={(e) => {
          const f = frac(e.clientX)
          if (hoverTip) {
            const r = ref.current!.getBoundingClientRect()
            setHover({ x: f * r.width, t: f * duration })
          }
          if (drag !== null) setDrag(f)
        }}
        onPointerUp={(e) => {
          if (drag === null) return
          usePlayer.getState().seek(frac(e.clientX) * duration)
          setDrag(null)
        }}
        onPointerLeave={() => setHover(null)}
      >
        <div className="seek-rail">
          <div className="seek-fill" style={{ width: `${pct}%` }} />
        </div>
        <div className="seek-thumb" style={{ left: `${pct}%` }} />
        {hover && duration > 0 && (
          <div className="seek-tip" style={{ left: hover.x }}>
            {fmtTime(hover.t)}
          </div>
        )}
      </div>
      {showTimes && (
        <span className="time right" onClick={() => setRemaining(!remaining)} title="Показывать оставшееся время">
          {remaining ? `-${fmtTime(Math.max(0, duration - shown))}` : fmtTime(duration)}
        </span>
      )}
    </div>
  )
}
