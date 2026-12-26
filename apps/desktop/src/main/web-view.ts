import { connect } from 'node:net'
import { WebContentsView, session, shell, type BrowserWindow, type Session, type WebContents } from 'electron'
import type { DesktopEvents } from '@tgcs/core/api/desktop.ts'
import { isGuide, webTools, type WebDevice, type WebTool, type webviewMethods } from '@tgcs/core/api/webview.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import { underTest } from './errors.ts'

type Emit = <K extends keyof DesktopEvents & string>(event: K, data: DesktopEvents[K]) => void
type Kind = 'serial' | 'usb' | 'hid'

/** The tests put a site of their own in the place of one of these. */
const replaced = underTest ? (JSON.parse(process.env['TGCS_WEB_TOOLS'] ?? '{}') as Partial<Record<WebTool, string>>) : {}
/** A guide that a test opens by the way, with HELP, is an empty page: no test reads the internet. */
export const urlOf = (tool: WebTool): string => replaced[tool] ?? (underTest && isGuide(tool) ? 'about:blank' : webTools[tool].url)

/** TP ConfigWebPage.Reachable: a radio that isn't there would otherwise take a minute to say so. */
const answers = (url: URL): Promise<boolean> => new Promise((done) => {
  const s = connect({ host: url.hostname, port: Number(url.port) || (url.protocol === 'https:' ? 443 : 80) })
  const end = (ok: boolean) => {
    s.destroy()
    done(ok)
  }
  s.setTimeout(2000, () => end(false))
  s.once('connect', () => end(true)).once('error', () => end(false))
})

interface Shown { view: WebContentsView; loaded: boolean; shown: boolean; choosing?: ((id: string | null) => void) | undefined }
/** One window's websites. Each has a session of its own, no preload, and leaves its own site only for the person's browser. */
export class WebViews {
  readonly #win: BrowserWindow
  readonly #emit: Emit
  readonly #views = new Map<WebTool, Shown>()

  constructor(win: BrowserWindow, emit: Emit) {
    this.#win = win
    this.#emit = emit
    win.on('closed', () => this.#views.clear())
  }

  readonly handlers: Handlers<typeof webviewMethods> = {
    'webview.show': async ({ tool, bounds }) => {
      const v = this.#views.get(tool) ?? this.#create(tool)
      const zoom = this.#win.webContents.getZoomFactor()
      v.view.setBounds({ x: Math.round(bounds.x * zoom), y: Math.round(bounds.y * zoom), width: Math.round(bounds.width * zoom), height: Math.round(bounds.height * zoom) })
      v.shown = true
      v.view.setVisible(v.loaded && !v.choosing)
      if (!v.loaded) await this.#load(tool)
    },
    'webview.hide': ({ tool }) => {
      const v = this.#views.get(tool)
      if (!v) return
      v.shown = false
      v.view.setVisible(false)
    },
    'webview.reload': async ({ tool }) => {
      const v = this.#views.get(tool)
      if (!v) return
      v.loaded = false
      v.view.setVisible(false)
      await this.#load(tool)
    },
    'webview.choose': ({ tool, id }) => this.#views.get(tool)?.choosing?.(id),
  }

  #create(tool: WebTool) {
    const s = session.fromPartition(`persist:web-${tool}`)
    this.#rules(tool, s)
    const view = new WebContentsView({ webPreferences: { session: s, sandbox: true, contextIsolation: true, nodeIntegration: false } })
    const v: Shown = { view, loaded: false, shown: true }
    this.#views.set(tool, v)
    view.setVisible(false)
    this.#win.contentView.addChildView(view)
    const { webContents: c } = view
    const site = new URL(urlOf(tool)).origin
    const outside = (url: string) => {
      if (/^https?:/.test(url) && !underTest) void shell.openExternal(url)
    }
    c.setWindowOpenHandler(({ url }) => {
      outside(url)
      return { action: 'deny' }
    })
    const stay = (e: Electron.Event<{ url: string; isMainFrame: boolean }>) => {
      if (!e.isMainFrame || new URL(e.url).origin === site) return
      e.preventDefault()
      outside(e.url)
    }
    c.on('will-navigate', stay).on('will-redirect', stay)
    return v
  }
  async #load(tool: WebTool): Promise<void> {
    const v = this.#views.get(tool)!
    const url = new URL(urlOf(tool))
    this.#emit('webview', { tool, state: 'loading' })
    const failed = (error: string) => this.#emit('webview', { tool, state: 'failed', error })
    if (url.protocol === 'http:' && !(await answers(url))) return failed(`No answer from ${url.hostname}.`)
    try {
      await v.view.webContents.loadURL(url.href)
    } catch (e) {
      // the site itself went on to another of its pages
      if ((e as { code?: string }).code !== 'ERR_ABORTED') return failed(`No answer from ${url.hostname}.`)
    }
    v.loaded = true
    v.view.setVisible(v.shown && !v.choosing)
    this.#emit('webview', { tool, state: 'loaded' })
  }

  /** What the site may have: the kinds of device named for it, one at a time, each picked by the person. */
  #rules(tool: WebTool, s: Session): void {
    const site = new URL(urlOf(tool)).origin
    const kinds: readonly string[] = webTools[tool].devices
    const may = (permission: string, origin: string) => new URL(origin).origin === site
      && (kinds.includes(permission) || permission === 'clipboard-sanitized-write' || permission === 'fullscreen' || (permission === 'fileSystem' && tool === 'edgetx'))
    s.setPermissionRequestHandler((_c, permission, done, d) => done(may(permission, d.requestingUrl ?? 'null:')))
    s.setPermissionCheckHandler((_c, permission, origin) => origin !== '' && may(permission, origin))
    const ask = <T>(kind: Kind, first: T[], name: (d: T) => WebDevice, answer: (id: string) => void, added: (cb: (d: T, there: boolean) => void) => () => void) => {
      const v = this.#views.get(tool)
      if (!v || !kinds.includes(kind)) return answer('')
      v.choosing?.(null)
      const found = new Map(first.map((d) => [name(d).id, name(d)]))
      const tell = (done: boolean) => this.#emit('webviewDevices', { tool, kind, devices: [...found.values()], done })
      const off = added((d, there) => {
        const n = name(d)
        if (there) found.set(n.id, n)
        else found.delete(n.id)
        tell(false)
      })
      v.choosing = (id) => {
        off()
        v.choosing = undefined
        tell(true)
        v.view.setVisible(v.shown && v.loaded)
        answer(id ?? '')
      }
      v.view.setVisible(false)
      tell(false)
    }
    s.on('select-serial-port', (e, ports, _c, answer) => {
      e.preventDefault()
      ask('serial', ports, (p) => ({ id: p.portId, name: p.displayName ? `${p.displayName} (${p.portName})` : p.portName }), answer, (cb) => {
        const [on, off] = [(_e: unknown, p: Electron.SerialPort, _c: WebContents) => cb(p, true), (_e: unknown, p: Electron.SerialPort, _c: WebContents) => cb(p, false)]
        s.on('serial-port-added', on).on('serial-port-removed', off)
        return () => void s.off('serial-port-added', on).off('serial-port-removed', off)
      })
    })
    s.on('select-usb-device', (e, { deviceList }, answer) => {
      e.preventDefault()
      ask('usb', deviceList, (d) => ({ id: d.deviceId, name: d.productName || `USB device ${d.vendorId.toString(16)}:${d.productId.toString(16)}` }), (id) => answer(id || undefined), (cb) => {
        const [on, off] = [(_e: unknown, d: Electron.USBDevice) => cb(d, true), (_e: unknown, d: Electron.USBDevice) => cb(d, false)]
        s.on('usb-device-added', on).on('usb-device-removed', off)
        return () => void s.off('usb-device-added', on).off('usb-device-removed', off)
      })
    })
    s.on('select-hid-device', (e, { deviceList }, answer) => {
      e.preventDefault()
      ask('hid', deviceList, (d) => ({ id: d.deviceId, name: d.name }), (id) => answer(id || undefined), (cb) => {
        const [on, off] = [(_e: unknown, { device }: { device: Electron.HIDDevice }) => cb(device, true), (_e: unknown, { device }: { device: Electron.HIDDevice }) => cb(device, false)]
        s.on('hid-device-added', on).on('hid-device-removed', off)
        return () => void s.off('hid-device-added', on).off('hid-device-removed', off)
      })
    })
  }
}
