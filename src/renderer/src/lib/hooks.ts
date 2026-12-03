import { useEffect, useRef, useState } from 'react'
import { engine } from '../audio/engine'
import { getTrack, useLibrary } from '../store/library'
import { usePlayer } from '../store/player'
import type { Track } from '../../../shared/types'

/**
 * Current playback position, polled `fps` times a second while mounted.
 * A timer instead of a requestAnimationFrame loop: rAF keeps the compositor producing frames at
 * the display refresh rate, which steals GPU time from games running next to the mini player.
 * Unchanged values (paused) don't re-render, and nothing runs while the window is hidden.
 */
export function usePosition(fps = 30): number {
  const [t, setT] = useState(engine.currentTime)
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) setT(engine.currentTime)
    }, 1000 / fps)
    return () => window.clearInterval(id)
  }, [fps])
  return t
}

/** index of the active synced-lyrics line; re-renders only when the line changes */
export function useActiveLine(times: number[]): number {
  const find = (): number => {
    const now = engine.currentTime
    let lo = 0
    let hi = times.length - 1
    let ans = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (times[mid] <= now + 0.15) {
        ans = mid
        lo = mid + 1
      } else hi = mid - 1
    }
    return ans
  }
  const [i, setI] = useState(find)
  useEffect(() => {
    setI(find())
    const id = window.setInterval(() => {
      if (!document.hidden) setI(find())
    }, 150)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [times])
  return i
}

export function useCurrentTrack(): Track | undefined {
  const id = usePlayer((s) => s.queue[s.index])
  useLibrary((s) => s.byId)
  return getTrack(id)
}

export function useClickOutside<T extends HTMLElement>(onOutside: () => void, active = true): React.RefObject<T | null> {
  const ref = useRef<T>(null)
  useEffect(() => {
    if (!active) return
    const h = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside()
    }
    window.addEventListener('mousedown', h)
    return () => window.removeEventListener('mousedown', h)
  }, [onOutside, active])
  return ref
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return v
}
