import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, MessageChannelMain, ipcMain, nativeTheme, screen, type BrowserWindowConstructorOptions, type Rectangle } from 'electron'
import type { DesktopEvents } from '@tgcs/core/api/desktop.ts'
import type { Server } from '@tgcs/core/rpc/index.ts'
import { portOf } from '../shared/ports.ts'
import { underTest } from './errors.ts'
import { folders, serveDesktop } from './desktop.ts'
import type { Host, HostName } from './hosts.ts'
import type { platformMethods } from '@tgcs/core/api/platform.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import type { Flashing } from './flashing.ts'
import type { Launches } from './launch.ts'
import { platformHandlers } from './platform.ts'
import type { AppLog } from './logging.ts'
import { origin } from './protocols.ts'
import type { Settings } from './settings.ts'
import { title } from './version.ts'

const onScreen = (x: number, y: number): boolean => screen.getAllDisplays().some(({ workArea: a }) => x >= a.x && y >= a.y && x < a.x + a.width && y < a.y + a.height)

/**
 * Windows draws the main window's minimize, maximize and close buttons, with its snap layouts, over the end of the page's top
 * bar, as high as that is (Shell.css .top) and without a ground of their own. The other systems' windows, and the pop-outs,
 * have the title bar of their system.
 */
const ownTitleBar = process.platform === 'win32'
/** The theme's ground and text, as the page last had them (ui/src/stores/themes.ts); the default theme's at the first start. */
export function colors(settings: Settings): { ground: string; text: string } {
  const [ground, text] = /^(#[\da-f]{6}) (#[\da-f]{6})$/i.exec(settings.get('ui_colors') ?? '')?.slice(1) ?? []
  return ground && text ? { ground, text } : nativeTheme.shouldUseDarkColors ? { ground: '#101112', text: '#FFFFFF' } : { ground: '#D9DDE1', text: '#0B0E12' }
}
const buttons = (settings: Settings) => ({ color: '#00000000', symbolColor: colors(settings).text, height: 40 })

/** The size asked for. Without a title bar of the system a window is made some pixels larger where the screen is scaled, 4 with each start at 150%. */
function sized(win: BrowserWindow, width: number, height: number): void {
  win.setBounds({ width, height })
  const got = win.getBounds()
  if (got.width !== width || got.height !== height) win.setBounds({ width: 2 * width - got.width, height: 2 * height - got.height })
}

/**
 * The app's icon for a window's title bar and the taskbar. Packaged, the program's own is every window's already; run from source
 * (`pnpm dev`) a window would have Electron's.
 */
const icon = app.isPackaged ? undefined : ['..', '../..'].map((up) => join(import.meta.dirname, up, 'resources', process.platform === 'win32' ? 'icon.ico' : 'icon.png')).find((f) => existsSync(f))

export class Windows {
  readonly #settings: Settings
  readonly #log: AppLog
  readonly #launches: Launches
  readonly #platform: Handlers<typeof platformMethods>
  readonly #hosts = new Map<HostName, Host>()
  /** the windows whose page has asked for its ports, with what main serves each */
  readonly #served = new Map<BrowserWindow, Server<DesktopEvents>>()
  readonly #popOuts = new Map<string, BrowserWindow>()
  #main: BrowserWindow | undefined

  readonly flashing: Flashing

  constructor(settings: Settings, log: AppLog, launches: Launches, flashing: Flashing) {
    this.flashing = flashing
    this.#launches = launches
    this.#platform = platformHandlers(settings, folders(settings).dataDir, flashing)
    launches.onAdd = () => {
      if (this.#main) this.#served.get(this.#main)?.emit('launch', {})
    }
    this.#settings = settings
    this.#log = log
    log.onLine((line) => {
      for (const s of this.#served.values()) s.emit('log', line)
    })
    settings.onChange((changed) => {
      for (const s of this.#served.values()) s.emit('settings', changed)
    })
    ipcMain.on('tgcs:ready', (e) => {
      const win = BrowserWindow.fromWebContents(e.sender)
      if (!win || e.senderFrame !== e.sender.mainFrame || !e.senderFrame.url.startsWith(`${origin}/`)) return
      this.#connect(win)
    })
  }

  setHosts(hosts: Host[]): void {
    for (const h of hosts) this.#hosts.set(h.name, h)
  }
  hostDown(name: HostName): void {
    for (const win of this.#served.keys()) win.webContents.send('tgcs:down', { name })
  }
  hostRestarted(name: HostName): void {
    for (const win of this.#served.keys()) this.#connectHost(win, name, true)
  }

  #connect(win: BrowserWindow): void {
    this.#served.get(win)?.close()
    const { port1, port2 } = new MessageChannelMain()
    this.#served.set(win, serveDesktop(portOf(port2), win, this.#settings, this, this.#log, this.#launches, this.#platform))
    win.webContents.postMessage('tgcs:port', { name: 'desktop' }, [port1])
    for (const name of this.#hosts.keys()) this.#connectHost(win, name, false)
  }
  #connectHost(win: BrowserWindow, name: HostName, restarted: boolean): void {
    const host = this.#hosts.get(name)
    if (!host?.running) return // its restart will connect the window
    const { port1, port2 } = new MessageChannelMain()
    host.connect(port2)
    win.webContents.postMessage('tgcs:port', { name, restarted }, [port1])
  }

  #create(query: Record<string, string>, bounds: Partial<Rectangle>, title: string, bar: BrowserWindowConstructorOptions = {}): BrowserWindow {
    const win = new BrowserWindow({
      ...bounds, ...bar, title, show: false, ...(icon && { icon }),
      minWidth: query['view'] ? 320 : 800, minHeight: query['view'] ? 240 : 600,
      backgroundColor: colors(this.#settings).ground,
      webPreferences: {
        preload: join(import.meta.dirname, 'preload.cjs'),
        contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false,
        // warnings and the link's display go on while another window covers this one
        backgroundThrottling: false,
      },
    })
    win.webContents.on('console-message', ({ level, message, sourceId, lineNumber }) =>
      this.#log.write(query['view'] ?? 'window', level === 'error' || level === 'warning' ? level : 'info', `${message}${level === 'error' && sourceId ? ` (${sourceId}:${lineNumber})` : ''}`))
    // hidden, it still paints: paintWhenInitiallyHidden is on unless told otherwise, and nothing is throttled
    if (!underTest) win.once('ready-to-show', () => win.show())
    win.on('closed', () => {
      this.#served.get(win)?.close()
      this.#served.delete(win)
    })
    const page = new URL(`${origin}/`)
    for (const [k, v] of Object.entries(query)) page.searchParams.set(k, v)
    void win.loadURL(page.href)
    return win
  }

  /** TP MainV2.cs, which has "(dev build)" on one that isn't a release, where this has its number, and maximized unless `always_fullscreen` is off, then where it was left, if a screen still shows that. */
  openMain(query: Record<string, string>): void {
    const s = this.#settings
    const [x, y] = [s.int('MainLocX'), s.int('MainLocY')]
    const [width, height] = [s.int('MainWidth') ?? 1440, s.int('MainHeight') ?? 900]
    const win = this.#create(query, { width, height, ...(x !== undefined && y !== undefined && onScreen(x, y) ? { x, y } : {}) }, title(), ownTitleBar ? { titleBarStyle: 'hidden', titleBarOverlay: buttons(s) } : {})
    if (ownTitleBar) {
      sized(win, width, height)
      const stop = s.onChange((changed) => {
        if (!('ui_colors' in changed)) return
        win.setTitleBarOverlay(buttons(s))
        win.setBackgroundColor(colors(s).ground)
      })
      win.on('closed', stop)
    }
    // the page's own title is the name alone
    win.on('page-title-updated', (e) => e.preventDefault())
    // maximizing shows a window
    if (!underTest && (s.bool('always_fullscreen', true) || (s.get('MainMaximised') ?? 'Maximized') === 'Maximized')) win.maximize()
    win.on('close', (e) => {
      if (!this.flashing.allows(win, () => win.close())) return e.preventDefault()
      const b = win.getNormalBounds()
      s.set({
        MainWidth: String(b.width), MainHeight: String(b.height), MainLocX: String(b.x), MainLocY: String(b.y),
        MainMaximised: win.isMaximized() || win.isFullScreen() ? 'Maximized' : 'Normal',
      })
    })
    win.on('closed', () => {
      this.#main = undefined
      // destroy() would not tell where they were
      for (const w of this.#popOuts.values()) w.close()
    })
    // a page that writes to a board holds on when it is reloaded, or closed; that is let go once the person insisted
    win.webContents.on('will-prevent-unload', (e) => {
      if (this.flashing.allows(win, () => win.webContents.reload())) e.preventDefault()
    })
    // Windows is shutting down
    win.on('query-session-end', (e) => {
      if (!this.flashing.allows(win, () => app.quit())) e.preventDefault()
    })
    this.#main = win
  }

  /** One of the app's windows, asked for from a window of its own, is shown by the main window's page. */
  showInMain(id: string): void {
    if (this.#main) this.#served.get(this.#main)?.emit('show', { window: id })
    this.focusMain()
  }

  focusMain(): void {
    if (underTest) return
    if (this.#main?.isMinimized()) this.#main.restore()
    this.#main?.focus()
  }

  popOut(view: string, title: string, width: number, height: number): void {
    const open = this.#popOuts.get(view)
    if (open) return underTest ? undefined : open.focus()
    // where it was left, if a screen still shows that
    const key = `popout_${view}`
    const [x, y, w, h] = (/^-?\d+(,-?\d+){3}$/.exec(this.#settings.get(key) ?? '')?.[0].split(',').map(Number) ?? []) as (number | undefined)[]
    const kept = x !== undefined && y !== undefined && w !== undefined && h !== undefined && w > 0 && h > 0
    const win = this.#create({ view, title }, kept ? { width: w, height: h, ...(onScreen(x, y) ? { x, y } : {}) } : { width: Math.round(width), height: Math.round(height) }, title)
    this.#popOuts.set(view, win)
    win.on('close', () => {
      const b = win.getNormalBounds()
      this.#settings.set({ [key]: [b.x, b.y, b.width, b.height].join() })
    })
    win.on('closed', () => this.#popOuts.delete(view))
  }
}
