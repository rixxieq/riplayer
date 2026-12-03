import { EQ_FREQS } from '../../../shared/defaults'
import type { EqState } from '../../../shared/types'
import { audioUrl } from '../lib/format'

interface Deck {
  audio: HTMLAudioElement
  gain: GainNode
  trackId: string | null
}

export interface EngineHandlers {
  onEnded: () => void
  onNearEnd: () => void
  onWantPreload: () => void
  onPlayState: (playing: boolean) => void
  onDuration: (d: number) => void
  onError: (trackId: string | null, msg: string) => void
  onTick: (time: number, dt: number) => void
}

const noop = (): void => {}

/**
 * Two "decks" (audio elements) feed one Web Audio graph:
 *   deck gain -> preamp -> 10 band EQ -> [compressor] -> master volume -> fader -> analyser -> output
 * The second deck is used for crossfades and for preloading the next track (gapless-ish playback).
 */
export class AudioEngine {
  readonly ctx: AudioContext
  readonly analyser: AnalyserNode
  private decks: [Deck, Deck]
  private cur = 0
  private preamp: GainNode
  private filters: BiquadFilterNode[]
  private compressor: DynamicsCompressorNode
  private master: GainNode
  private fader: GainNode
  private normalizeOn = false
  private eq: EqState | null = null
  private speed = 1
  crossfade = 0
  gapless = true
  private nearEndFired = false
  private preloadAsked = false
  private fadeTimer: number | null = null
  private pauseToken = 0
  private lastTick = performance.now()
  handlers: EngineHandlers = {
    onEnded: noop,
    onNearEnd: noop,
    onWantPreload: noop,
    onPlayState: noop,
    onDuration: noop,
    onError: noop,
    onTick: noop
  }

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'playback' })
    this.preamp = this.ctx.createGain()
    this.filters = EQ_FREQS.map((f, i) => {
      const b = this.ctx.createBiquadFilter()
      b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking'
      b.frequency.value = f
      b.Q.value = 1.1
      b.gain.value = 0
      return b
    })
    this.compressor = this.ctx.createDynamicsCompressor()
    this.compressor.threshold.value = -20
    this.compressor.knee.value = 12
    this.compressor.ratio.value = 4
    this.compressor.attack.value = 0.01
    this.compressor.release.value = 0.25
    this.master = this.ctx.createGain()
    this.fader = this.ctx.createGain()
    this.analyser = this.ctx.createAnalyser()
    this.analyser.fftSize = 4096
    this.analyser.smoothingTimeConstant = 0.78

    let node: AudioNode = this.preamp
    for (const f of this.filters) {
      node.connect(f)
      node = f
    }
    this.routeTail()
    this.master.connect(this.fader)
    this.fader.connect(this.analyser)
    this.analyser.connect(this.ctx.destination)

    this.decks = [this.makeDeck(), this.makeDeck()]
    window.setInterval(() => this.tick(), 200)
  }

  private makeDeck(): Deck {
    const audio = new Audio()
    audio.crossOrigin = 'anonymous'
    audio.preload = 'auto'
    const src = this.ctx.createMediaElementSource(audio)
    const gain = this.ctx.createGain()
    src.connect(gain)
    gain.connect(this.preamp)
    const deck: Deck = { audio, gain, trackId: null }
    const isActive = (): boolean => this.decks[this.cur] === deck
    audio.addEventListener('ended', () => isActive() && this.handlers.onEnded())
    audio.addEventListener('play', () => isActive() && this.handlers.onPlayState(true))
    audio.addEventListener('pause', () => isActive() && this.handlers.onPlayState(false))
    const dur = (): void => {
      if (isActive() && isFinite(audio.duration)) this.handlers.onDuration(audio.duration)
    }
    audio.addEventListener('loadedmetadata', dur)
    audio.addEventListener('durationchange', dur)
    audio.addEventListener('error', () => {
      if (!isActive() || !audio.getAttribute('src')) return
      const e = audio.error
      this.handlers.onError(deck.trackId, e ? `код ${e.code}${e.message ? ': ' + e.message : ''}` : 'неизвестная ошибка')
    })
    return deck
  }

  private routeTail(): void {
    const last = this.filters[this.filters.length - 1]
    last.disconnect()
    this.compressor.disconnect()
    if (this.normalizeOn) {
      last.connect(this.compressor)
      this.compressor.connect(this.master)
    } else {
      last.connect(this.master)
    }
  }

  private get active(): Deck {
    return this.decks[this.cur]
  }

  private get idle(): Deck {
    return this.decks[1 - this.cur]
  }

  get currentTime(): number {
    return this.active.audio.currentTime || 0
  }

  get duration(): number {
    const d = this.active.audio.duration
    return isFinite(d) ? d : 0
  }

  get paused(): boolean {
    return this.active.audio.paused
  }

  get currentId(): string | null {
    return this.active.trackId
  }

  private tick(): void {
    const now = performance.now()
    const dt = (now - this.lastTick) / 1000
    this.lastTick = now
    const a = this.active.audio
    if (!a.paused && this.active.trackId) {
      this.handlers.onTick(a.currentTime, dt)
      const d = this.duration
      if (d > 0) {
        const left = d - a.currentTime
        if (this.crossfade > 0 && !this.nearEndFired && d > this.crossfade * 2.5 && left <= this.crossfade) {
          this.nearEndFired = true
          this.handlers.onNearEnd()
        }
        if (this.gapless && this.crossfade === 0 && !this.preloadAsked && left <= 12) {
          this.preloadAsked = true
          this.handlers.onWantPreload()
        }
      }
    }
  }

  private stopDeck(d: Deck): void {
    d.audio.pause()
    d.audio.removeAttribute('src')
    d.audio.load()
    d.trackId = null
  }

  private resetGain(d: Deck, v = 1): void {
    const g = d.gain.gain
    g.cancelScheduledValues(this.ctx.currentTime)
    g.setValueAtTime(v, this.ctx.currentTime)
  }

  private cancelFade(): void {
    if (this.fadeTimer !== null) {
      clearTimeout(this.fadeTimer)
      this.fadeTimer = null
      this.stopDeck(this.idle)
    }
    this.resetGain(this.active)
  }

  /** Hard switch to a track (uses the preloaded deck if it already holds this track). */
  async load(id: string, opts: { autoplay?: boolean; startAt?: number } = {}): Promise<void> {
    const { autoplay = true, startAt = 0 } = opts
    this.cancelFade()
    if (this.idle.trackId === id && this.idle.audio.getAttribute('src')) {
      this.stopDeck(this.active)
      this.cur = 1 - this.cur
    } else {
      this.stopDeck(this.idle)
      const d = this.active
      d.trackId = id
      d.audio.src = audioUrl(id)
    }
    const d = this.active
    this.resetGain(d)
    d.audio.playbackRate = this.speed
    d.audio.defaultPlaybackRate = this.speed
    if (startAt > 0) d.audio.currentTime = startAt
    else if (d.audio.currentTime > 0) d.audio.currentTime = 0
    this.nearEndFired = false
    this.preloadAsked = false
    if (autoplay) await this.play()
  }

  /** Starts loading the next track in the idle deck so it can start instantly. */
  preload(id: string): void {
    if (this.idle.trackId === id || this.active.trackId === id) return
    this.idle.trackId = id
    this.idle.audio.src = audioUrl(id)
    this.idle.audio.load()
  }

  crossfadeTo(id: string, seconds: number): void {
    const from = this.active
    const to = this.idle
    if (this.fadeTimer !== null) clearTimeout(this.fadeTimer)
    if (to.trackId !== id || !to.audio.getAttribute('src')) {
      to.trackId = id
      to.audio.src = audioUrl(id)
    }
    to.audio.currentTime = 0
    to.audio.playbackRate = this.speed
    const now = this.ctx.currentTime
    to.gain.gain.cancelScheduledValues(now)
    to.gain.gain.setValueAtTime(0.0001, now)
    to.gain.gain.exponentialRampToValueAtTime(1, now + seconds)
    from.gain.gain.cancelScheduledValues(now)
    from.gain.gain.setValueAtTime(Math.max(0.0001, from.gain.gain.value), now)
    from.gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds)
    this.cur = 1 - this.cur
    this.nearEndFired = false
    this.preloadAsked = false
    void to.audio.play().catch((e: Error) => this.handlers.onError(id, e.message))
    this.handlers.onPlayState(true)
    this.fadeTimer = window.setTimeout(() => {
      this.fadeTimer = null
      if (this.decks[1 - this.cur] === from) this.stopDeck(from)
    }, seconds * 1000 + 150)
  }

  async play(): Promise<void> {
    const token = ++this.pauseToken
    if (this.ctx.state !== 'running') await this.ctx.resume().catch(() => {})
    if (!this.active.audio.getAttribute('src')) return
    const now = this.ctx.currentTime
    this.fader.gain.cancelScheduledValues(now)
    this.fader.gain.setValueAtTime(Math.max(0.0001, this.fader.gain.value), now)
    this.fader.gain.exponentialRampToValueAtTime(1, now + 0.12)
    try {
      if (token === this.pauseToken) await this.active.audio.play()
    } catch (e) {
      const err = e as Error
      if (err.name !== 'AbortError') this.handlers.onError(this.active.trackId, err.message)
    }
  }

  pause(fadeSeconds = 0.12): void {
    const token = ++this.pauseToken
    const now = this.ctx.currentTime
    this.fader.gain.cancelScheduledValues(now)
    this.fader.gain.setValueAtTime(Math.max(0.0001, this.fader.gain.value), now)
    this.fader.gain.exponentialRampToValueAtTime(0.0001, now + fadeSeconds)
    window.setTimeout(() => {
      if (token !== this.pauseToken) return
      if (this.fadeTimer !== null) this.cancelFade()
      this.active.audio.pause()
    }, fadeSeconds * 1000)
  }

  stop(): void {
    this.cancelFade()
    this.active.audio.pause()
    this.active.audio.currentTime = 0
  }

  seek(t: number): void {
    const a = this.active.audio
    if (!a.getAttribute('src')) return
    if (this.fadeTimer !== null) this.cancelFade()
    a.currentTime = Math.max(0, Math.min(t, (this.duration || t) - 0.05))
    if (this.duration - a.currentTime > this.crossfade) this.nearEndFired = false
    if (this.duration - a.currentTime > 12) this.preloadAsked = false
  }

  setVolume(v: number, muted: boolean): void {
    const target = muted ? 0 : Math.pow(Math.max(0, Math.min(1, v)), 2)
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03)
  }

  setSpeed(r: number): void {
    this.speed = r
    for (const d of this.decks) {
      d.audio.playbackRate = r
      d.audio.defaultPlaybackRate = r
    }
  }

  setNormalize(on: boolean): void {
    if (this.normalizeOn === on) return
    this.normalizeOn = on
    this.routeTail()
  }

  setEq(eq: EqState): void {
    this.eq = eq
    const t = this.ctx.currentTime
    const on = eq.enabled
    this.preamp.gain.setTargetAtTime(on ? Math.pow(10, eq.preamp / 20) : 1, t, 0.02)
    this.filters.forEach((f, i) => f.gain.setTargetAtTime(on ? eq.gains[i] ?? 0 : 0, t, 0.02))
  }

  getEq(): EqState | null {
    return this.eq
  }

  private respFilters: BiquadFilterNode[] | null = null

  /** frequency response of the EQ settings in dB (computed from target values, not the gliding ones) */
  response(freqs: Float32Array): Float32Array {
    if (!this.respFilters) {
      const off = new OfflineAudioContext(1, 128, this.ctx.sampleRate)
      this.respFilters = this.filters.map((src) => {
        const f = off.createBiquadFilter()
        f.type = src.type
        f.frequency.value = src.frequency.value
        f.Q.value = src.Q.value
        return f
      })
    }
    const eq = this.eq
    const total = new Float32Array(freqs.length)
    const mag = new Float32Array(freqs.length)
    const phase = new Float32Array(freqs.length)
    this.respFilters.forEach((f, i) => {
      f.gain.value = eq?.enabled ? eq.gains[i] ?? 0 : 0
      f.getFrequencyResponse(freqs as Float32Array<ArrayBuffer>, mag as Float32Array<ArrayBuffer>, phase as Float32Array<ArrayBuffer>)
      for (let k = 0; k < freqs.length; k++) total[k] += 20 * Math.log10(mag[k] || 1e-6)
    })
    const pre = eq?.enabled ? eq.preamp : 0
    for (let k = 0; k < freqs.length; k++) total[k] += pre
    return total
  }

  async setOutputDevice(id: string): Promise<boolean> {
    const ctx = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }
    if (!ctx.setSinkId) return false
    try {
      await ctx.setSinkId(id === 'default' ? '' : id)
      return true
    } catch {
      return false
    }
  }
}

export const engine = new AudioEngine()
