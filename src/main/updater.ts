/**
 * Auto-update from GitHub Releases (electron-updater, latest.yml published by the release workflow).
 *
 * The update is downloaded by the app itself, so the file carries no "downloaded from the internet"
 * mark and SmartScreen doesn't stop it. It installs silently with --updated, which also makes the
 * NSIS installer keep the desktop shortcut where it is.
 *
 * The portable exe can't update itself: there it only reports that a newer version exists, with a
 * link to the release page.
 */
import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateStatus } from '../shared/types'

const FIRST_CHECK_MS = 15_000
const CHECK_EVERY_MS = 4 * 3600_000
const RELEASES_URL = 'https://github.com/rixxieq/riplayer/releases'

export class Updater {
  private status: UpdateStatus
  private timer: NodeJS.Timeout | null = null
  private first: NodeJS.Timeout | null = null
  private readonly portable = !!process.env.PORTABLE_EXECUTABLE_FILE
  private readonly supported = app.isPackaged

  constructor(
    private onStatus: (s: UpdateStatus) => void,
    private beforeInstall: () => void
  ) {
    this.status = { state: this.supported ? 'idle' : 'unsupported', current: app.getVersion(), portable: this.portable }
    if (!this.supported) return
    autoUpdater.autoDownload = !this.portable
    autoUpdater.autoInstallOnAppQuit = !this.portable
    autoUpdater.allowPrerelease = false
    autoUpdater.logger = null
    autoUpdater.on('checking-for-update', () => this.set({ state: 'checking' }))
    autoUpdater.on('update-not-available', () => this.set({ state: 'none', checkedAt: Date.now() }))
    autoUpdater.on('update-available', (info) =>
      this.set({
        state: this.portable ? 'available' : 'downloading',
        version: info.version,
        percent: 0,
        url: `${RELEASES_URL}/tag/v${info.version}`,
        checkedAt: Date.now()
      })
    )
    autoUpdater.on('download-progress', (p) => this.set({ state: 'downloading', percent: Math.round(p.percent) }))
    autoUpdater.on('update-downloaded', (info) => this.set({ state: 'ready', version: info.version, percent: 100 }))
    autoUpdater.on('error', (err) => this.set({ state: 'error', error: String(err?.message ?? err).split('\n')[0].slice(0, 200) }))
  }

  get(): UpdateStatus {
    return this.status
  }

  /** automatic checks: shortly after start, then every few hours */
  setAuto(on: boolean): void {
    if (this.first) clearTimeout(this.first)
    if (this.timer) clearInterval(this.timer)
    this.first = this.timer = null
    if (!on || !this.supported) return
    this.first = setTimeout(() => void this.check(), FIRST_CHECK_MS)
    this.timer = setInterval(() => void this.check(), CHECK_EVERY_MS)
  }

  async check(): Promise<UpdateStatus> {
    if (!this.supported) return this.status
    // don't restart a running download or drop a ready update
    if (this.status.state === 'downloading' || this.status.state === 'ready' || this.status.state === 'checking') return this.status
    try {
      await autoUpdater.checkForUpdates()
    } catch {
      /* reported through the 'error' event */
    }
    return this.status
  }

  install(): void {
    if (this.status.state !== 'ready') return
    this.beforeInstall()
    // silent install, relaunch afterwards
    setImmediate(() => autoUpdater.quitAndInstall(true, true))
  }

  private set(patch: Partial<UpdateStatus>): void {
    this.status = { ...this.status, error: undefined, ...patch }
    this.onStatus(this.status)
  }
}
