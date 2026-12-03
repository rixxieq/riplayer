import { useEffect, useRef } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { engine } from '../audio/engine'
import { EQ_PRESETS } from '../audio/presets'
import { EQ_FREQS } from '../../../shared/defaults'
import { useUser } from '../store/user'
import { useUi } from '../store/ui'
import { usePlayer } from '../store/player'

const fLabel = (f: number): string => (f >= 1000 ? `${f / 1000}k` : String(f))

function Curve(): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const eq = useUser((s) => s.eq)
  useEffect(() => {
    let raf = 0
    let frames = 0
    const draw = (): void => {
      const c = ref.current
      if (!c) return
      const dpr = window.devicePixelRatio || 1
      const w = c.clientWidth
      const h = c.clientHeight
      c.width = w * dpr
      c.height = h * dpr
      const ctx = c.getContext('2d')!
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const n = 200
      const freqs = new Float32Array(n)
      for (let i = 0; i < n; i++) freqs[i] = 20 * Math.pow(20000 / 20, i / (n - 1))
      const db = engine.response(freqs)
      const range = 15
      const y = (v: number): number => h / 2 - (Math.max(-range, Math.min(range, v)) / range) * (h / 2 - 6)
      ctx.clearRect(0, 0, w, h)
      ctx.strokeStyle = 'rgba(255,255,255,0.07)'
      ctx.lineWidth = 1
      for (const g of [-12, -6, 0, 6, 12]) {
        ctx.beginPath()
        ctx.moveTo(0, y(g))
        ctx.lineTo(w, y(g))
        ctx.stroke()
      }
      const accent = getComputedStyle(c).getPropertyValue('--accent').trim() || '#8b5cf6'
      const grad = ctx.createLinearGradient(0, 0, 0, h)
      grad.addColorStop(0, accent)
      grad.addColorStop(1, 'transparent')
      ctx.beginPath()
      ctx.moveTo(0, y(0))
      for (let i = 0; i < n; i++) ctx.lineTo((i / (n - 1)) * w, y(db[i]))
      ctx.lineTo(w, y(0))
      ctx.closePath()
      ctx.globalAlpha = 0.25
      ctx.fillStyle = grad
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.beginPath()
      for (let i = 0; i < n; i++) {
        const px = (i / (n - 1)) * w
        if (i) ctx.lineTo(px, y(db[i]))
        else ctx.moveTo(px, y(db[i]))
      }
      ctx.strokeStyle = accent
      ctx.lineWidth = 2
      ctx.stroke()
      // filters glide to their target values: redraw for a few frames
      if (++frames < 20) raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [eq])
  return <canvas ref={ref} className="eq-curve" />
}

export function Equalizer(): React.JSX.Element | null {
  const open = useUi((s) => s.eqOpen)
  const eq = useUser((s) => s.eq)
  const normalize = useUser((s) => s.settings.normalize)
  const speed = usePlayer((s) => s.speed)
  if (!open) return null
  const setEq = useUser.getState().setEq
  const setGain = (i: number, v: number): void => {
    const gains = [...eq.gains]
    gains[i] = v
    setEq({ gains, preset: 'custom', enabled: true })
  }
  return (
    <div className="modal-layer" onMouseDown={(e) => e.target === e.currentTarget && useUi.getState().setEqOpen(false)}>
      <div className="modal eq-modal">
        <div className="modal-head">
          <h3>Эквалайзер</h3>
          <label className="switch">
            <input type="checkbox" checked={eq.enabled} onChange={(e) => setEq({ enabled: e.target.checked })} />
            <span />
          </label>
          <div className="grow" />
          <button className="icon-btn sm" title="Сбросить" onClick={() => setEq({ gains: EQ_FREQS.map(() => 0), preamp: 0, preset: 'flat' })}>
            <RotateCcw size={16} />
          </button>
          <button className="icon-btn sm" onClick={() => useUi.getState().setEqOpen(false)}>
            <X size={18} />
          </button>
        </div>
        <div className="eq-presets">
          {EQ_PRESETS.map((p) => (
            <button
              key={p.id}
              className={`chip ${eq.preset === p.id ? 'on' : ''}`}
              onClick={() => setEq({ gains: [...p.gains], preset: p.id, enabled: true })}
            >
              {p.name}
            </button>
          ))}
          {eq.preset === 'custom' && <button className="chip on">Свой</button>}
        </div>
        <div className={`eq-body ${eq.enabled ? '' : 'disabled'}`}>
          <Curve />
          <div className="eq-sliders">
            <div className="eq-band pre">
              <span className="eq-val">{eq.preamp > 0 ? '+' : ''}{eq.preamp.toFixed(1)}</span>
              <input
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={eq.preamp}
                onChange={(e) => setEq({ preamp: parseFloat(e.target.value), enabled: true })}
                onDoubleClick={() => setEq({ preamp: 0 })}
              />
              <span className="eq-freq">Предусил.</span>
            </div>
            <div className="eq-divider" />
            {EQ_FREQS.map((f, i) => (
              <div className="eq-band" key={f}>
                <span className="eq-val">{eq.gains[i] > 0 ? '+' : ''}{eq.gains[i].toFixed(1)}</span>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={eq.gains[i]}
                  onChange={(e) => setGain(i, parseFloat(e.target.value))}
                  onDoubleClick={() => setGain(i, 0)}
                />
                <span className="eq-freq">{fLabel(f)}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="eq-footer">
          <label className="check">
            <input type="checkbox" checked={normalize} onChange={(e) => useUser.getState().setSettings({ normalize: e.target.checked })} />
            <span>Выравнивание громкости (компрессор)</span>
          </label>
          <div className="eq-speed">
            <span>Скорость</span>
            <input type="range" min={0.5} max={2} step={0.05} value={speed} onChange={(e) => usePlayer.getState().setSpeed(parseFloat(e.target.value))} onDoubleClick={() => usePlayer.getState().setSpeed(1)} />
            <b>{speed.toFixed(2)}×</b>
          </div>
        </div>
        <div className="eq-hint">Двойной щелчок по ползунку — сброс в 0</div>
      </div>
    </div>
  )
}
