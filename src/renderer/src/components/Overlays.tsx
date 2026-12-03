import { useEffect, useRef, useState } from 'react'
import { CircleCheck, Info, X } from 'lucide-react'
import { useUi } from '../store/ui'
import { getTrack } from '../store/library'
import { useUser } from '../store/user'
import { fmtSize, fmtTime, timeAgo } from '../lib/format'
import { Cover } from './Cover'

export function Toasts(): React.JSX.Element {
  const toasts = useUi((s) => s.toasts)
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind ?? 'info'}`} onClick={() => useUi.getState().dismissToast(t.id)}>
          {t.kind === 'success' ? <CircleCheck size={17} /> : t.kind === 'error' ? <X size={17} /> : <Info size={17} />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  )
}

function Prompt({ title, label, value, confirm, onSubmit }: { title: string; label?: string; value: string; confirm: string; onSubmit: (v: string) => void }): React.JSX.Element {
  const [v, setV] = useState(value)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const close = (): void => useUi.getState().setModal(null)
  return (
    <form
      className="modal small"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit(v)
        close()
      }}
    >
      <h3>{title}</h3>
      {label && <label className="field-label">{label}</label>}
      <input ref={ref} className="field" value={v} onChange={(e) => setV(e.target.value)} maxLength={100} />
      <div className="modal-actions">
        <button type="button" className="btn ghost" onClick={close}>
          Отмена
        </button>
        <button type="submit" className="btn primary">
          {confirm}
        </button>
      </div>
    </form>
  )
}

function TrackInfo({ id }: { id: string }): React.JSX.Element | null {
  const t = getTrack(id)
  const stat = useUser((s) => s.stats[id])
  if (!t) return null
  const rows: [string, React.ReactNode][] = [
    ['Название', t.title],
    ['Исполнитель', t.artist],
    ['Альбом', t.album],
    ['Исполнитель альбома', t.albumArtist],
    ['Номер', [t.discNo ? `диск ${t.discNo}` : null, t.trackNo ? `трек ${t.trackNo}` : null].filter(Boolean).join(', ') || '—'],
    ['Год', t.year ?? '—'],
    ['Жанр', t.genre ?? '—'],
    ['Длительность', fmtTime(t.duration)],
    ['Формат', `${t.container}${t.codec && t.codec !== t.container ? ` (${t.codec})` : ''}${t.lossless ? ', без потерь' : ''}`],
    ['Битрейт', `${Math.round(t.bitrate / 1000)} кбит/с`],
    ['Дискретизация', t.sampleRate ? `${(t.sampleRate / 1000).toFixed(1)} кГц${t.bitsPerSample ? `, ${t.bitsPerSample} бит` : ''}` : '—'],
    ['Каналы', t.channels === 1 ? 'моно' : t.channels === 2 ? 'стерео' : t.channels],
    ['Размер', fmtSize(t.size)],
    ['Прослушиваний', stat?.plays ?? 0],
    ['Последнее', stat?.last ? timeAgo(stat.last) : '—'],
    ['Файл', <span className="path" key="p">{t.path}</span>]
  ]
  return (
    <div className="modal info-modal">
      <div className="info-head">
        <Cover id={t.coverId} size={88} />
        <div>
          <h3>{t.title}</h3>
          <p>{t.artist}</p>
        </div>
        <button className="icon-btn sm" onClick={() => useUi.getState().setModal(null)}>
          <X size={18} />
        </button>
      </div>
      <div className="info-grid">
        {rows.map(([k, v]) => (
          <div key={k} className="info-row">
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <div className="modal-actions">
        <button className="btn ghost" onClick={() => void window.rip.showTrack(t.id)}>
          Показать в проводнике
        </button>
        <button className="btn primary" onClick={() => useUi.getState().setModal(null)}>
          Готово
        </button>
      </div>
    </div>
  )
}

export const SHORTCUTS: [string, string][] = [
  ['Пробел', 'Воспроизведение / пауза'],
  ['Ctrl + → / ←', 'Следующий / предыдущий трек'],
  ['→ / ←', 'Перемотка на 5 секунд'],
  ['Shift + → / ←', 'Перемотка на 30 секунд'],
  ['Ctrl + ↑ / ↓', 'Громкость'],
  ['M', 'Без звука'],
  ['S', 'Перемешивание'],
  ['R', 'Режим повтора'],
  ['L', 'В любимые'],
  ['Q', 'Очередь'],
  ['Y', 'Текст песни'],
  ['E', 'Эквалайзер'],
  ['F', 'Полноэкранный плеер'],
  ['Ctrl + K / Ctrl + F', 'Поиск'],
  ['Ctrl + M', 'Мини-плеер'],
  ['Alt + ← / →', 'Назад / вперёд'],
  ['Ctrl + ,', 'Настройки'],
  ['?', 'Эта подсказка']
]

function Shortcuts(): React.JSX.Element {
  return (
    <div className="modal shortcuts-modal">
      <div className="modal-head">
        <h3>Горячие клавиши</h3>
        <div className="grow" />
        <button className="icon-btn sm" onClick={() => useUi.getState().setModal(null)}>
          <X size={18} />
        </button>
      </div>
      <div className="shortcut-grid">
        {SHORTCUTS.map(([k, v]) => (
          <div key={k} className="shortcut">
            <kbd>{k}</kbd>
            <span>{v}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function Modals(): React.JSX.Element | null {
  const modal = useUi((s) => s.modal)
  useEffect(() => {
    if (!modal) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        useUi.getState().setModal(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [modal])
  if (!modal) return null
  const close = (): void => useUi.getState().setModal(null)
  return (
    <div className="modal-layer" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      {modal.type === 'prompt' && <Prompt {...modal} />}
      {modal.type === 'confirm' && (
        <div className="modal small">
          <h3>{modal.title}</h3>
          <p className="modal-text">{modal.text}</p>
          <div className="modal-actions">
            <button className="btn ghost" onClick={close}>
              Отмена
            </button>
            <button
              className={`btn ${modal.danger ? 'danger' : 'primary'}`}
              autoFocus
              onClick={() => {
                modal.onConfirm()
                close()
              }}
            >
              {modal.confirm}
            </button>
          </div>
        </div>
      )}
      {modal.type === 'trackInfo' && <TrackInfo id={modal.trackId} />}
      {modal.type === 'shortcuts' && <Shortcuts />}
    </div>
  )
}
