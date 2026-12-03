import { app } from 'electron'
import { promises as fsp, readFileSync } from 'node:fs'
import path from 'node:path'
import { defaultState } from '../shared/defaults'
import type { PersistedState } from '../shared/types'

const file = (): string => path.join(app.getPath('userData'), 'state.json')

export function loadStateSync(): PersistedState {
  const def = defaultState()
  try {
    const data = JSON.parse(readFileSync(file(), 'utf8')) as Partial<PersistedState>
    return withLibrary({
      ...def,
      ...data,
      settings: { ...def.settings, ...(data.settings ?? {}) },
      eq: { ...def.eq, ...(data.eq ?? {}) }
    })
  } catch {
    return withLibrary(def)
  }
}

/** default music folder: <user's Music folder>\riplayer */
function withLibrary(s: PersistedState): PersistedState {
  if (!s.settings.libraryPath) s.settings.libraryPath = path.join(app.getPath('music'), 'riplayer')
  return s
}

let pending: string | null = null
let writing = false

/** resolves once nothing is queued or being written */
export async function flushState(): Promise<void> {
  while (writing || pending) await new Promise((r) => setTimeout(r, 20))
}

export async function saveState(state: PersistedState): Promise<void> {
  pending = JSON.stringify(state)
  if (writing) return
  writing = true
  try {
    while (pending) {
      const data = pending
      pending = null
      const tmp = file() + '.tmp'
      await fsp.writeFile(tmp, data)
      await fsp.rename(tmp, file())
    }
  } finally {
    writing = false
  }
}

interface WinBounds {
  x?: number
  y?: number
  width: number
  height: number
  maximized?: boolean
  /** last size and position of the mini player */
  mini?: { x: number; y: number; width: number; height: number }
}

const winFile = (): string => path.join(app.getPath('userData'), 'window.json')

export function loadBounds(): WinBounds {
  try {
    return JSON.parse(readFileSync(winFile(), 'utf8')) as WinBounds
  } catch {
    return { width: 1340, height: 860 }
  }
}

export function saveBounds(b: WinBounds): void {
  void fsp.writeFile(winFile(), JSON.stringify(b)).catch(() => {})
}
