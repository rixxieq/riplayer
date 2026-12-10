import { useEffect, useState } from 'react'
import { ChevronDown, ListMusic, Maximize, MicVocal, Minimize } from 'lucide-react'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { useUser } from '../store/user'
import { useCurrentTrack } from '../lib/hooks'
import { coverUrl, trackQuality } from '../lib/format'
import { Cover } from './Cover'
import { SeekBar } from './SeekBar'
import { LikeButton, TransportControls, VolumeControl } from './PlayerBar'
import { ArtistLinks } from './ArtistLinks'
import { LyricsView } from './Lyrics'
import { QueuePanel } from './QueuePanel'
import { Visualizer } from './Visualizer'
import { WindowControls } from './TitleBar'

export function NowPlaying(): React.JSX.Element | null {
  const open = useUi((s) => s.nowPlaying)
  const t = useCurrentTrack()
  const playing = usePlayer((s) => s.isPlaying)
  const context = usePlayer((s) => s.context)
  const showViz = useUser((s) => s.settings.visualizer)
  const fullscreen = useUi((s) => s.fullscreen)
  const [side, setSide] = useState<'lyrics' | 'queue'>('lyrics')
  const [shown, setShown] = useState(open)

  useEffect(() => {
    if (open) setShown(true)
    else {
      const id = window.setTimeout(() => setShown(false), 320)
      return () => clearTimeout(id)
    }
  }, [open])

  if (!shown) return null
  const bg = coverUrl(t?.coverId)
  const ui = useUi.getState()

  return (
    <div className={`now-playing ${open ? 'open' : 'closing'} ${fullscreen ? 'fs' : ''}`}>
      <div className="np-bg">
        {bg && <img src={bg} alt="" />}
        <div className="np-shade" />
      </div>
      <div className="np-top drag">
        <button className="icon-btn no-drag" onClick={() => ui.setNowPlaying(false)} title="Свернуть (Esc)">
          <ChevronDown size={26} />
        </button>
        <div className="np-context">
          {context && (
            <>
              <span>Играет из</span>
              <b>{context.label}</b>
            </>
          )}
        </div>
        <div className="np-tabs no-drag">
          <button className={`chip ${side === 'lyrics' ? 'on' : ''}`} onClick={() => setSide('lyrics')}>
            <MicVocal size={15} /> Текст
          </button>
          <button className={`chip ${side === 'queue' ? 'on' : ''}`} onClick={() => setSide('queue')}>
            <ListMusic size={15} /> Очередь
          </button>
          <button
            className="icon-btn np-fs"
            onClick={() => window.rip.setFullscreen(!fullscreen)}
            title={fullscreen ? 'Выйти из полноэкранного режима (F11, Esc)' : 'Во весь экран (F11)'}
          >
            {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
          </button>
        </div>
        {!fullscreen && <WindowControls />}
      </div>
      <div className="np-main">
        <div className="np-left">
          <div className={`np-cover ${playing ? 'playing' : ''}`}>
            <Cover id={t?.coverId} eager />
          </div>
          <div className="np-info">
            <div className="np-titles">
              <h1 title={t?.title}>{t?.title ?? 'Ничего не играет'}</h1>
              {t && (
                <div className="np-artist">
                  <ArtistLinks track={t} />
                  <span className="dot">·</span>
                  <button className="link" onClick={() => ui.navigate({ name: 'album', id: t.albumId })}>
                    {t.album}
                  </button>
                </div>
              )}
            </div>
            <LikeButton id={t?.id} size={24} />
          </div>
          <SeekBar />
          <div className="np-controls">
            <TransportControls big />
          </div>
          <div className="np-bottom">
            {t && <span className="quality-pill">{trackQuality(t)}</span>}
            <VolumeControl />
          </div>
        </div>
        <div className="np-right">{side === 'lyrics' ? <LyricsView track={t} big /> : <QueuePanel />}</div>
      </div>
      {showViz && <Visualizer className="np-viz" bars={120} opacity={0.22} gap={0.3} />}
    </div>
  )
}
