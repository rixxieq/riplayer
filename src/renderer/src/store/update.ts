import { create } from 'zustand'
import type { UpdateStatus } from '../../../shared/types'

interface UpdateStore {
  status: UpdateStatus | null
}

export const useUpdate = create<UpdateStore>(() => ({ status: null }))

let started = false
/** subscribe once to the main process updater */
export function initUpdates(): void {
  if (started) return
  started = true
  void window.rip.getUpdate().then((s) => s && useUpdate.setState({ status: s }))
  window.rip.onUpdate((s) => useUpdate.setState({ status: s }))
}

export async function checkUpdates(): Promise<void> {
  const s = await window.rip.checkUpdate()
  if (s) useUpdate.setState({ status: s })
}
