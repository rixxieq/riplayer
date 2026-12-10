import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Gamepad2, Maximize2, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, X } from 'lucide-react'
import { usePlayer } from '../store/player'
import { useUser } from '../store/user'
import { useActiveLine, useCurrentTrack } from '../lib/hooks'
import { coverUrl } from '../lib/format'
import { parseLrc, type LyricLine } from '../lib/lrc'
import { Cover } from './Cover'
import { SeekBar } from './SeekBar'
import { LikeButton, VolumeControl } from './PlayerBar'
import { useLyrics } from './Lyrics'

/*
 * The mini player often sits on top of games. Every frame a topmost window draws makes Windows
 * recompose the game underneath, so it never runs requestAnimationFrame loops or live CSS blur,
 * and React re-renders only when the lyric line changes. Game mode goes further: no transitions
 * at all (one redraw per line) and the progress bar moves every 5 s. Outside game mode it animates
 * normally (CSS transitions, hover states).
 */

/** Blurred cover backdrop rendered once per track into a tiny canvas (scaled up by CSS). */
function Backdrop({ url }: { url: string | null }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#0c0c10'
    ctx.fillRect(0, 0, c.width, c.height)
    if (!url) return
    let alive = true
    const img = new Image()
    img.onload = () => {
      if (!alive) return
      ctx.filter = 'blur(3px) saturate(1.5) brightness(0.45)'
      ctx.drawImage(img, -8, -8, c.width + 16, c.height + 16)
    }
    img.src = url
    return () => {
      alive = false
    }
  }, [url])
  return <canvas ref={ref} className="mini-bg" width={48} height={48} />
}

/** lines kept in the DOM around the active one: line changes re-raster a tiny layer, not the whole song */
const BEFORE = 2
const AFTER = 10

/**
 * Synced lyrics as a sliding column, like the main lyrics view: the active line glides to the upper
 * part of the box and the next lines stay visible below it. Only a small window of lines is
 * rendered; when it shifts, the column is moved back to where the lines were on screen (FLIP) and
 * glides from there with a CSS transition — or, in game mode, jumps in a single redraw. Lines fade by distance from the active one instead of a mask.
 */
function MiniLyrics({ lines, smooth }: { lines: LyricLine[]; smooth: boolean }): React.JSX.Element {
  const times = useMemo(() => lines.map((l) => l.time), [lines])
  const active = useActiveLine(times)
  const box = useRef<HTMLDivElement>(null)
  const col = useRef<HTMLDivElement>(null)
  const offset = useRef(0)
  /** on-screen y of each rendered line (by index) after the last layout */
  const placed = useRef(new Map<number, number>())

  const from = Math.max(0, active - BEFORE)
  const to = Math.min(lines.length, Math.max(0, active) + AFTER + 1)

  useLayoutEffect(() => {
    const b = box.current
    const c = col.current
    if (!b || !c) return
    const apply = (y: number): void => {
      offset.current = y
      c.style.transform = `translate3d(0, ${-y}px, 0)`
    }
    const remember = (shift: number): void => {
      placed.current.clear()
      for (const el of Array.from(c.children) as HTMLElement[]) placed.current.set(Number(el.dataset.i), el.offsetTop - shift)
    }
    const target = (): number => {
      const el = c.querySelector<HTMLElement>(`[data-i="${Math.max(0, active)}"]`)
      return el ? Math.max(0, el.offsetTop - b.clientHeight * 0.2) : 0
    }
    // jump without animation (FLIP start position, resizes)
    const jump = (y: number): void => {
      c.style.transition = 'none'
      apply(y)
      void c.offsetHeight
      c.style.transition = ''
    }

    const dest = target()
    const el = c.querySelector<HTMLElement>(`[data-i="${Math.max(0, active)}"]`)
    const was = placed.current.get(Math.max(0, active))
    if (smooth && el && was !== undefined && !document.hidden) {
      // put the lines back where they were on screen, then let the CSS transition glide them
      jump(el.offsetTop - was)
      apply(dest)
    } else jump(dest) // game mode: a single redraw per line
    remember(dest)

    // ResizeObserver also fires once right after observe(): react only to real size changes,
    // otherwise it would cut the glide short
    let size = `${b.clientWidth}x${b.clientHeight}`
    const ro = new ResizeObserver(() => {
      const now = `${b.clientWidth}x${b.clientHeight}`
      if (now === size) return
      size = now
      const d = target()
      jump(d)
      remember(d)
    })
    ro.observe(b)
    return () => ro.disconnect()
  }, [active, lines, smooth])

  return (
    <div className="mini-lyrics" ref={box}>
      <div className="mini-lyrics-col" ref={col}>
        {lines.slice(from, to).map((l, k) => {
          const i = from + k
          const d = i - active
          const cls = d === 0 ? 'active' : d < 0 ? (d === -1 ? 'past' : 'far') : d <= 2 ? 'next' : 'far'
          return (
            <p key={i} data-i={i} className={cls} onClick={() => usePlayer.getState().seek(l.time)}>
              {l.text || '♪'}
            </p>
          )
        })}
      </div>
    </div>
  )
}

/** controls keep their clicks; everything else (cover, title, lyrics, background) moves the window */
const NO_DRAG = 'button, input, .seek, .volume, .mini-seek, .mini-controls, .mini-win'

type DragHandlers = Pick<React.HTMLAttributes<HTMLDivElement>, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onLostPointerCapture' | 'onClickCapture'>

function useWindowDrag(): DragHandlers {
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)
  const end = (): void => {
    if (!drag.current) return
    suppressClick.current = drag.current.moved
    drag.current = null
    window.rip.miniDragEnd()
  }
  return {
    onPointerDown: (e) => {
      if (e.button !== 0 || (e.target as Element).closest(NO_DRAG)) return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { x: e.screenX, y: e.screenY, moved: false }
      suppressClick.current = false
      window.rip.miniDragStart()
    },
    onPointerMove: (e) => {
      // remember whether this became a drag, so releasing over a lyric line doesn't also seek
      const d = drag.current
      if (d && !d.moved && Math.abs(e.screenX - d.x) + Math.abs(e.screenY - d.y) >= 4) d.moved = true
    },
    onPointerUp: end,
    onLostPointerCapture: end,
    onClickCapture: (e) => {
      if (suppressClick.current) {
        suppressClick.current = false
        e.stopPropagation()
      }
    }
  }
}

export function MiniPlayer(): React.JSX.Element {
  const dragHandlers = useWindowDrag()
  const t = useCurrentTrack()
  const playing = usePlayer((s) => s.isPlaying)
  const shuffle = usePlayer((s) => s.shuffle)
  const repeat = usePlayer((s) => s.repeat)
  const { data } = useLyrics(t ?? undefined)
  const lines = useMemo(() => (data?.synced ? parseLrc(data.synced) : []), [data])
  const hasLyrics = lines.length > 0
  const p = usePlayer.getState
  const gameMode = useUser((s) => s.settings.miniGameMode)

  return (
    <div className="mini-host">
      <div {...dragHandlers} className={`mini ${hasLyrics ? 'has-lyrics' : 'no-lyrics'} ${gameMode ? 'game' : 'smooth'}`}>
        <Backdrop url={coverUrl(t?.coverId, true)} />

        <div className="mini-head">
          <Cover id={t?.coverId} small className="mini-cover" eager />
          <div className="mini-meta">
            <span className="mini-title" title={t?.title}>
              {t?.title ?? 'riplayer'}
            </span>
            <span className="mini-artist">{t?.artist ?? 'Ничего не играет'}</span>
          </div>
        </div>

        <div className="mini-stage">
          {hasLyrics ? <MiniLyrics key={t?.id} lines={lines} smooth={!gameMode} /> : <Cover id={t?.coverId} className="mini-art" eager />}
        </div>

        <div className="mini-seek no-drag">
          {/* game mode: no running clock, progress moves every 5 s */}
          {gameMode ? <SeekBar compact fps={0.2} showTimes={false} hoverTip={false} /> : <SeekBar compact fps={4} />}
        </div>

        <div className="mini-controls no-drag">
          <span className="mc-like">
            <LikeButton id={t?.id} size={16} />
          </span>
          <button className={`icon-btn sm toggle mc-opt ${shuffle ? 'on' : ''}`} onClick={() => p().toggleShuffle()} title="Перемешать">
            <Shuffle size={15} />
          </button>
          <button className="icon-btn sm" onClick={() => p().prev()} title="Предыдущий">
            <SkipBack size={17} fill="currentColor" />
          </button>
          <button className="play-btn sm" onClick={() => p().toggle()} title={playing ? 'Пауза' : 'Играть'}>
            {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" style={{ marginLeft: 2 }} />}
          </button>
          <button className="icon-btn sm" onClick={() => p().next()} title="Следующий">
            <SkipForward size={17} fill="currentColor" />
          </button>
          <button
            className={`icon-btn sm toggle mc-opt ${repeat !== 'off' ? 'on' : ''}`}
            onClick={() => p().cycleRepeat()}
            title={repeat === 'one' ? 'Повтор трека' : repeat === 'all' ? 'Повтор очереди' : 'Повтор выключен'}
          >
            {repeat === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
          </button>
          <span className="mc-vol">
            <VolumeControl />
          </span>
        </div>

        <div className="mini-win no-drag">
          <button
            className={`icon-btn xs ${gameMode ? 'on' : ''}`}
            title={
              gameMode
                ? 'Игровой режим включён: текст переключается без анимации, прогресс обновляется раз в 5 секунд — меньше всего влияет на игры'
                : 'Включить игровой режим: меньше перерисовок поверх игр'
            }
            onClick={() => useUser.getState().setSettings({ miniGameMode: !gameMode })}
          >
            <Gamepad2 size={14} />
          </button>
          <button className="icon-btn xs" title="Развернуть" onClick={() => window.rip.setMini(false)}>
            <Maximize2 size={13} />
          </button>
          <button className="icon-btn xs" title="Закрыть мини-плеер" onClick={() => window.rip.setMini(false)}>
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  )
}
