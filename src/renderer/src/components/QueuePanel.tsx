import { useState } from 'react'
import { GripVertical, Play, X } from 'lucide-react'
import { usePlayer } from '../store/player'
import { getTrack, useLibrary } from '../store/library'
import { useUi } from '../store/ui'
import { DND_TYPE, readDragTracks, trackMenu } from '../lib/actions'
import { fmtDuration, fmtTime, nTracks } from '../lib/format'
import { Cover } from './Cover'
import type { Track } from '../../../shared/types'

const Q_TYPE = 'application/x-riplayer-queue'

function QueueRow({
  t,
  i,
  current,
  onDragOver,
  dropBefore
}: {
  t: Track
  i: number
  current?: boolean
  onDragOver: (e: React.DragEvent, i: number) => void
  dropBefore: boolean
}): React.JSX.Element {
  const playing = usePlayer((s) => s.isPlaying)
  return (
    <>
      {dropBefore && <div className="drop-line" />}
      <div
        className={`q-row ${current ? 'current' : ''}`}
        onDoubleClick={() => usePlayer.getState().jump(i)}
        onContextMenu={(e) => {
          e.preventDefault()
          useUi.getState().openMenu(e.clientX, e.clientY, trackMenu([t], { queueIndexes: current ? undefined : [i] }))
        }}
        draggable={!current}
        onDragStart={(e) => {
          e.dataTransfer.setData(Q_TYPE, String(i))
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragOver={(e) => onDragOver(e, i)}
      >
        {!current && <GripVertical size={14} className="grip" />}
        <div className="q-art" onClick={() => usePlayer.getState().jump(i)}>
          <Cover id={t.coverId} small size={40} />
          {current && playing ? (
            <span className="eq-anim on-art">
              <i />
              <i />
              <i />
            </span>
          ) : (
            <span className="q-play">
              <Play size={14} fill="currentColor" />
            </span>
          )}
        </div>
        <div className="q-meta">
          <span className={`q-title ${current ? 'accent' : ''}`}>{t.title}</span>
          <span className="q-artist">{t.artist}</span>
        </div>
        <span className="q-dur">{fmtTime(t.duration)}</span>
        {!current && (
          <button className="icon-btn sm q-remove" onClick={() => usePlayer.getState().removeAt([i])} title="Убрать">
            <X size={14} />
          </button>
        )}
      </div>
    </>
  )
}

export function QueuePanel(): React.JSX.Element {
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const context = usePlayer((s) => s.context)
  useLibrary((s) => s.byId)
  const [dropAt, setDropAt] = useState<number | null>(null)

  const cur = getTrack(queue[index])
  const upcoming = queue.slice(index + 1)
  const upTracks = upcoming.map((id) => getTrack(id)).filter(Boolean) as Track[]
  const upDuration = upTracks.reduce((s, t) => s + t.duration, 0)

  const onDragOver = (e: React.DragEvent, i: number): void => {
    if (!e.dataTransfer.types.includes(Q_TYPE) && !e.dataTransfer.types.includes(DND_TYPE)) return
    e.preventDefault()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setDropAt(Math.max(index + 1, e.clientY < r.top + r.height / 2 ? i : i + 1))
  }
  const onDrop = (e: React.DragEvent): void => {
    e.preventDefault()
    const from = e.dataTransfer.getData(Q_TYPE)
    const at = dropAt ?? queue.length
    if (from !== '') usePlayer.getState().move(parseInt(from, 10), at)
    else {
      const ids = readDragTracks(e)
      if (ids) {
        const q = [...usePlayer.getState().queue]
        q.splice(at, 0, ...ids)
        if (!usePlayer.getState().queue.length) usePlayer.getState().playTracks(ids, 0, null)
        else usePlayer.setState({ queue: q })
      }
    }
    setDropAt(null)
  }

  return (
    <div
      className="queue-panel"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(DND_TYPE) || e.dataTransfer.types.includes(Q_TYPE)) e.preventDefault()
      }}
      onDrop={onDrop}
      onDragLeave={(e) => {
        if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setDropAt(null)
      }}
    >
      {!cur && <div className="panel-empty">Очередь пуста. Включите альбом, плейлист или перетащите сюда треки.</div>}
      {cur && (
        <>
          <div className="q-section">Сейчас играет</div>
          <QueueRow t={cur} i={index} current onDragOver={() => {}} dropBefore={false} />
          <div className="q-section with-action">
            <span>
              Далее{context ? ` · ${context.label}` : ''}
              {upTracks.length > 0 && <em> — {nTracks(upTracks.length)}, {fmtDuration(upDuration)}</em>}
            </span>
            {upcoming.length > 0 && (
              <button className="more-link" onClick={() => usePlayer.getState().clearUpcoming()}>
                Очистить
              </button>
            )}
          </div>
          {upcoming.length === 0 && <div className="panel-empty small">Больше ничего нет. Перетащите треки сюда, чтобы добавить.</div>}
          {upcoming.slice(0, 300).map((id, k) => {
            const t = getTrack(id)
            const i = index + 1 + k
            return t ? <QueueRow key={`${id}:${i}`} t={t} i={i} onDragOver={onDragOver} dropBefore={dropAt === i} /> : null
          })}
          {dropAt === queue.length && <div className="drop-line" />}
          {upcoming.length > 300 && <div className="panel-empty small">…и ещё {upcoming.length - 300}</div>}
        </>
      )}
    </div>
  )
}
