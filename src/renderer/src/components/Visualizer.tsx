import { useEffect, useRef } from 'react'
import { engine } from '../audio/engine'
import { usePlayer } from '../store/player'
import { hexToRgb } from '../lib/color'

interface Props {
  bars?: number
  className?: string
  mirror?: boolean
  gap?: number
  opacity?: number
}

function lighten(color: string): string {
  let rgb: number[] | null = null
  if (/^#[0-9a-f]{6}$/i.test(color)) rgb = hexToRgb(color)
  else {
    const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(color)
    if (m) rgb = [+m[1], +m[2], +m[3]]
  }
  if (!rgb) return color
  const [r, g, b] = rgb.map((c) => Math.round(c + (255 - c) * 0.6))
  return `rgb(${r}, ${g}, ${b})`
}

/** log-spaced spectrum bars drawn from the shared analyser */
export function Visualizer({ bars = 64, className = '', mirror = false, gap = 0.35, opacity = 1 }: Props): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  const playing = usePlayer((s) => s.isPlaying)

  useEffect(() => {
    const c = canvas.current!
    const ctx = c.getContext('2d')!
    const an = engine.analyser
    const data = new Uint8Array(an.frequencyBinCount)
    const binHz = engine.ctx.sampleRate / an.fftSize
    const edges: number[] = []
    const fMin = 35
    const fMax = 16000
    for (let i = 0; i <= bars; i++) edges.push(Math.round((fMin * Math.pow(fMax / fMin, i / bars)) / binHz))
    const levels = new Float32Array(bars)
    let raf = 0
    let color = '#8b5cf6'
    let colorAt = 0
    let idleFrames = 0

    const draw = (now: number): void => {
      raf = requestAnimationFrame(draw)
      const dpr = window.devicePixelRatio || 1
      const w = c.clientWidth
      const h = c.clientHeight
      if (!w || !h) return
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr)
        c.height = Math.round(h * dpr)
      }
      if (now - colorAt > 500) {
        colorAt = now
        color = getComputedStyle(c).getPropertyValue('--accent').trim() || color
      }
      an.getByteFrequencyData(data)
      let energy = 0
      for (let i = 0; i < bars; i++) {
        const a = edges[i]
        const b = Math.max(a + 1, edges[i + 1])
        let peak = 0
        for (let k = a; k < b && k < data.length; k++) peak = Math.max(peak, data[k])
        // gentle tilt so highs are visible
        const v = Math.pow(peak / 255, 1.6) * (0.85 + (i / bars) * 0.35)
        levels[i] = v > levels[i] ? v : levels[i] * 0.9 + v * 0.1
        energy += levels[i]
      }
      if (energy < 0.001) {
        if (++idleFrames > 3) {
          ctx.clearRect(0, 0, c.width, c.height)
          return
        }
      } else idleFrames = 0
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const bw = w / bars
      const grad = ctx.createLinearGradient(0, h, 0, 0)
      grad.addColorStop(0, color)
      grad.addColorStop(1, lighten(color))
      ctx.fillStyle = grad
      ctx.globalAlpha = opacity
      for (let i = 0; i < bars; i++) {
        const bh = Math.max(2, Math.min(1, levels[i]) * (mirror ? h / 2 : h))
        const x = i * bw + (bw * gap) / 2
        const bwi = bw * (1 - gap)
        const r = Math.min(bwi / 2, 3)
        ctx.beginPath()
        if (mirror) ctx.roundRect(x, h / 2 - bh, bwi, bh * 2, r)
        else ctx.roundRect(x, h - bh, bwi, bh, [r, r, 0, 0])
        ctx.fill()
      }
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [bars, mirror, gap, opacity])

  return <canvas ref={canvas} className={`visualizer ${playing ? 'on' : ''} ${className}`} />
}
