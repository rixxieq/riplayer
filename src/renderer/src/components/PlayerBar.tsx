import { useEffect, useRef, useState } from 'react'
import { Gauge, Heart, ListMusic, Maximize2, MicVocal, Moon, Pause, PictureInPicture2, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, SlidersHorizontal, Volume1, Volume2, VolumeX } from 'lucide-react'
import { usePlayer } from '../store/player'
import { useUi, type MenuItem } from '../store/ui'
import { useUser } from '../store/user'
import { useCurrentTrack } from '../lib/hooks'
import { Cover } from './Cover'
import { SeekBar } from './SeekBar'
import { Visualizer } from './Visualizer'
import { ArtistLinks } from './ArtistLinks'
import { trackMenu } from '../lib/actions'

export function PlayButton({ size = 22, className = '' }: { size?: number; className?: string }): React.JSX.Element {
  const playing = usePlayer((s) => s.isPlaying)
  return (
    <button className={`play-btn ${className}`} onClick={() => usePlayer.getState().toggle()} title={playing ? 'Пауза (Пробел)' : 'Играть (Пробел)'}>
      {playing ? <Pause size={size} fill="currentColor" /> : <Play size={size} fill="currentColor" style={{ marginLeft: size * 0.1 }} />}
    </button>
  )
}

export function TransportControls({ big = false }: { big?: boolean }): React.JSX.Element {
  const shuffle = usePlayer((s) => s.shuffle)
  const repeat = usePlayer((s) => s.repeat)
  const p = usePlayer.getState
  const s = big ? 24 : 19
  return (
    <div className={`transport ${big ? 'big' : ''}`}>
      <button className={`icon-btn toggle ${shuffle ? 'on' : ''}`} onClick={() => p().toggleShuffle()} title="Перемешать (S)">
        <Shuffle size={s - 2} />
      </button>
      <button className="icon-btn" onClick={() => p().prev()} title="Предыдущий (Ctrl+←)">
        <SkipBack size={s} fill="currentColor" />
      </button>
      <PlayButton size={big ? 28 : 20} />
      <button className="icon-btn" onClick={() => p().next()} title="Следующий (Ctrl+→)">
        <SkipForward size={s} fill="currentColor" />
      </button>
      <button
        className={`icon-btn toggle ${repeat !== 'off' ? 'on' : ''}`}
        onClick={() => p().cycleRepeat()}
        title={repeat === 'one' ? 'Повтор трека (R)' : repeat === 'all' ? 'Повтор очереди (R)' : 'Повтор выключен (R)'}
      >
        {repeat === 'one' ? <Repeat1 size={s - 2} /> : <Repeat size={s - 2} />}
      </button>
    </div>
  )
}

export function LikeButton({ id, size = 18 }: { id: string | undefined; size?: number }): React.JSX.Element | null {
  const liked = useUser((s) => (id ? id in s.likes : false))
  const [pop, setPop] = useState(false)
  if (!id) return null
  return (
    <button
      className={`icon-btn like ${liked ? 'on' : ''} ${pop ? 'pop' : ''}`}
      onClick={(e) => {
        e.stopPropagation()
        const now = useUser.getState().toggleLike(id)
        if (now) {
          setPop(true)
          window.setTimeout(() => setPop(false), 400)
        }
      }}
      title={liked ? 'Убрать из любимых (L)' : 'В любимые (L)'}
    >
      <Heart size={size} fill={liked ? 'currentColor' : 'none'} />
    </button>
  )
}

export function VolumeControl(): React.JSX.Element {
  const volume = usePlayer((s) => s.volume)
  const muted = usePlayer((s) => s.muted)
  const ref = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState(false)
  const v = muted ? 0 : volume
  const set = (clientX: number): void => {
    const r = ref.current!.getBoundingClientRect()
    usePlayer.getState().setVolume((clientX - r.left) / r.width)
  }
  return (
    <div
      className="volume"
      onWheel={(e) => usePlayer.getState().setVolume(volume + (e.deltaY < 0 ? 0.05 : -0.05))}
      title={`Громкость ${Math.round(v * 100)}%`}
    >
      <button className="icon-btn" onClick={() => usePlayer.getState().toggleMute()} title="Без звука (M)">
        {v === 0 ? <VolumeX size={19} /> : v < 0.5 ? <Volume1 size={19} /> : <Volume2 size={19} />}
      </button>
      <div
        ref={ref}
        className={`vol-track ${drag ? 'dragging' : ''}`}
        onPointerDown={(e) => {
          ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
          setDrag(true)
          set(e.clientX)
        }}
        onPointerMove={(e) => drag && set(e.clientX)}
        onPointerUp={() => setDrag(false)}
      >
        <div className="seek-rail">
          <div className="seek-fill" style={{ width: `${v * 100}%` }} />
        </div>
        <div className="seek-thumb" style={{ left: `${v * 100}%` }} />
      </div>
    </div>
  )
}

function sleepLabel(endsAt: number | null): string {
  if (!endsAt) return ''
  const m = Math.max(0, Math.ceil((endsAt - Date.now()) / 60000))
  return `${m} мин`
}

export function sleepMenu(): MenuItem[] {
  const p = usePlayer.getState()
  const cur = p.sleep
  const opt = (min: number): MenuItem => ({
    label: `${min} минут`,
    hint: cur.mode === 'time' && cur.minutes === min ? '✓' : undefined,
    onClick: () => {
      p.setSleep({ mode: 'time', endsAt: Date.now() + min * 60000, minutes: min })
      useUi.getState().toast(`Таймер сна: ${min} мин`)
    }
  })
  return [
    { label: 'Таймер сна', disabled: true },
    opt(5),
    opt(15),
    opt(30),
    opt(45),
    opt(60),
    opt(90),
    {
      label: 'До конца трека',
      hint: cur.mode === 'track' ? '✓' : undefined,
      onClick: () => {
        p.setSleep({ mode: 'track', endsAt: null })
        useUi.getState().toast('Остановлю после текущего трека')
      }
    },
    { separator: true },
    { label: 'Выключить таймер', disabled: cur.mode === 'off', onClick: () => p.setSleep({ mode: 'off', endsAt: null }) }
  ]
}

export function speedMenu(): MenuItem[] {
  const p = usePlayer.getState()
  return [
    { label: 'Скорость воспроизведения', disabled: true },
    ...[0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2].map((r) => ({
      label: r === 1 ? 'Обычная (1×)' : `${r}×`,
      hint: p.speed === r ? '✓' : undefined,
      onClick: () => p.setSpeed(r)
    }))
  ]
}

export function PlayerBar(): React.JSX.Element {
  const t = useCurrentTrack()
  const panel = useUi((s) => s.panel)
  const eqOpen = useUi((s) => s.eqOpen)
  const eqEnabled = useUser((s) => s.eq.enabled)
  const showViz = useUser((s) => s.settings.visualizer)
  const sleep = usePlayer((s) => s.sleep)
  const speed = usePlayer((s) => s.speed)
  const [, force] = useState(0)
  useEffect(() => {
    if (sleep.mode !== 'time') return
    const id = window.setInterval(() => force((x) => x + 1), 15000)
    return () => clearInterval(id)
  }, [sleep.mode])
  const ui = useUi.getState()

  return (
    <footer className="player-bar">
      {showViz && <Visualizer className="bar-viz" bars={96} opacity={0.13} gap={0.25} />}
      <div className="pb-left">
        {t ? (
          <>
            <button className="pb-cover" onClick={() => ui.setNowPlaying(true)} title="Открыть плеер (F)">
              <Cover id={t.coverId} small size={58} eager />
              <span className="pb-expand">
                <Maximize2 size={16} />
              </span>
            </button>
            <div
              className="pb-meta"
              onContextMenu={(e) => {
                e.preventDefault()
                ui.openMenu(e.clientX, e.clientY, trackMenu([t]))
              }}
            >
              <button className="pb-title" onClick={() => ui.navigate({ name: 'album', id: t.albumId })} title={t.title}>
                {t.title}
              </button>
              <div className="pb-artist">
                <ArtistLinks track={t} />
              </div>
            </div>
            <LikeButton id={t.id} />
          </>
        ) : (
          <div className="pb-empty">Выберите трек, чтобы начать</div>
        )}
      </div>
      <div className="pb-center">
        <TransportControls />
        <SeekBar />
      </div>
      <div className="pb-right">
        <button
          className={`icon-btn toggle ${speed !== 1 ? 'on' : ''}`}
          title="Скорость"
          onClick={(e) => {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
            ui.openMenu(r.left, r.top - 8, speedMenu())
          }}
        >
          {speed !== 1 ? <span className="speed-badge">{speed}×</span> : <Gauge size={18} />}
        </button>
        <button
          className={`icon-btn toggle ${sleep.mode !== 'off' ? 'on' : ''}`}
          title="Таймер сна"
          onClick={(e) => {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
            ui.openMenu(r.left, r.top - 8, sleepMenu())
          }}
        >
          <Moon size={18} />
          {sleep.mode === 'time' && <span className="badge">{sleepLabel(sleep.endsAt)}</span>}
        </button>
        <button className={`icon-btn toggle ${panel === 'lyrics' ? 'on' : ''}`} onClick={() => ui.togglePanel('lyrics')} title="Текст песни (Y)">
          <MicVocal size={18} />
        </button>
        <button className={`icon-btn toggle ${panel === 'queue' ? 'on' : ''}`} onClick={() => ui.togglePanel('queue')} title="Очередь (Q)">
          <ListMusic size={19} />
        </button>
        <button className={`icon-btn toggle ${eqOpen || eqEnabled ? 'on' : ''}`} onClick={() => ui.setEqOpen(!eqOpen)} title="Эквалайзер (E)">
          <SlidersHorizontal size={18} />
        </button>
        <button className="icon-btn" onClick={() => window.rip.setMini(true)} title="Мини-плеер (Ctrl+M)">
          <PictureInPicture2 size={18} />
        </button>
        <VolumeControl />
      </div>
    </footer>
  )
}
