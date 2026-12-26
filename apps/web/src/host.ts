/**
 * What is behind the interface in a browser: the link host and the services, each in a worker, and what Electron's main process
 * does, in the page. A popped-out window has none of its own: it is given its ports by the window that opened it.
 */
import type { LogLine, DesktopEvents } from '@tgcs/core/api/desktop.ts'
import { servicesConfig } from '@tgcs/core/api/services-config.ts'
import type { Server } from '@tgcs/core/rpc/index.ts'
import { link, portOf } from '@tgcs/ui/stores/clients.ts'
import type { Attach, BrowserHost } from '@tgcs/ui/stores/browser-host.ts'
import { serveDesktop } from './desktop.ts'
import { dataDir, fileAt, type Picked } from './files.ts'
import { showFolder } from './Folder.tsx'
import type { FromWorker, ToWorker } from './messages.ts'
import { Mounts } from './pick.ts'
import { Settings } from './settings.ts'

const names = ['link', 'services'] as const
type Name = (typeof names)[number]
/** lines the Console shows, as many as the desktop app keeps */
const LINES = 2000
const hello = 'tgcs:hello'

/** A popped-out window's: the ports come from the main one. */
function fromOpener(opener: Window): BrowserHost {
  return {
    connect(attach) {
      window.addEventListener('message', (e: MessageEvent<{ type?: string; name?: Parameters<Attach>[0] }>) => {
        if (e.source === opener && e.origin === location.origin && e.data.type === 'tgcs:port' && e.data.name && e.ports[0]) attach(e.data.name, portOf(e.ports[0]))
      })
      opener.postMessage(hello, location.origin)
    },
  }
}

export function startHost(): BrowserHost {
  const query = new URLSearchParams(location.search)
  if (query.has('view') && window.opener) return fromOpener(window.opener as Window)

  const settings = new Settings(localStorage)
  const workers: Record<Name, Worker> = {
    link: new Worker(new URL('./worker/link.ts', import.meta.url), { type: 'module', name: query.has('quiet') ? 'link quiet' : 'link' }),
    services: new Worker(new URL('./worker/services.ts', import.meta.url), { type: 'module', name: 'services' }),
  }
  const send = (to: Name, m: ToWorker, transfer: Transferable[] = []) => workers[to].postMessage(m, transfer)

  const desktops = new Map<Window, Server<DesktopEvents>>()
  const lines: LogLine[] = []
  const log = (source: string, level: LogLine['level'], text: string) => {
    const line = { time: Date.now(), source, level, text }
    lines.push(line)
    if (lines.length > LINES) lines.shift()
    for (const d of desktops.values()) d.emit('log', line)
  }
  const said = (v: unknown) => (v instanceof Error ? (v.stack ?? v.message) : typeof v === 'string' ? v : JSON.stringify(v) ?? String(v))
  for (const [name, level] of [['log', 'info'], ['info', 'info'], ['warn', 'warning'], ['error', 'error']] as const) {
    const own = console[name].bind(console)
    console[name] = (...all: unknown[]) => {
      own(...all)
      log('window', level, all.map(said).join(' '))
    }
  }

  // ---- the workers

  const flashing = new Set<Name>()
  const mounting = new Map<string, () => void>()
  for (const name of names) {
    workers[name].onmessage = ({ data: m }: MessageEvent<FromWorker>) => {
      if ('log' in m) log(name, m.log.level, m.log.text)
      else if ('flashing' in m) {
        if (m.flashing) flashing.add(name)
        else flashing.delete(name)
        // the link host keeps off the serial ports while the services write to a board
        if (name === 'services') send('link', { flashing: m.flashing })
      } else if ('mounted' in m) mounting.get(`${name} ${m.mounted}`)?.()
    }
    workers[name].onerror = (e) => console.error(`The ${name} worker: ${e.message || 'it could not be started'}`)
  }
  const mounts = new Mounts((id: string, entries: [string, Picked][]) => Promise.all(names.map((name) => new Promise<void>((resolve) => {
    const key = `${name} ${id}`
    mounting.set(key, () => {
      mounting.delete(key)
      resolve()
    })
    send(name, { mount: id, entries })
  }))))
  const configure = () => {
    const c = servicesConfig(settings)
    for (const name of names) send(name, { configure: c })
  }
  configure()
  settings.onChange((changed) => {
    configure()
    for (const d of desktops.values()) d.emit('settings', changed)
  })
  window.addEventListener('storage', (e) => e.storageArea === localStorage && settings.changedElsewhere(e.key))

  // ---- the windows

  // a theme may have been put there or taken away: the storage tells of no change
  const browse = async (path: string) => {
    await showFolder(path)
    for (const d of desktops.values()) d.emit('themes', {})
  }
  const connect = (win: Window, attach: (name: Name | 'desktop', port: MessagePort) => void) => {
    desktops.get(win)?.close()
    const mine = new MessageChannel()
    desktops.set(win, serveDesktop(portOf(mine.port2), win, { settings, mounts, lines, flashing: () => flashing.size > 0, showFolder: (p) => void browse(p) }))
    attach('desktop', mine.port1)
    for (const name of names) {
      const { port1, port2 } = new MessageChannel()
      send(name, { port: true }, [port2])
      attach(name, port1)
    }
  }
  const popOuts = new Set<Window>()
  window.addEventListener('message', (e) => {
    const from = e.source as Window | null
    if (!from || from === window || e.origin !== location.origin || e.data !== hello) return
    popOuts.add(from)
    connect(from, (name, port) => from.postMessage({ type: 'tgcs:port', name }, location.origin, [port]))
  })
  // a window that has closed doesn't say so
  setInterval(() => {
    for (const w of popOuts) if (w.closed) {
      popOuts.delete(w)
      desktops.get(w)?.close()
      desktops.delete(w)
    }
  }, 2000)
  window.addEventListener('pagehide', () => { for (const w of popOuts) w.close() })
  // a tab is closed more easily than an app, and the link goes with it
  const open = new Set<string>()
  link.on('link', (l) => void (l.state === 'open' ? open.add(l.id) : open.delete(l.id)))
  link.on('linkRemoved', ({ id }) => void open.delete(id))
  window.addEventListener('beforeunload', (e) => { if (open.size || flashing.size) e.preventDefault() })

  // flight logs are kept in the storage: without this the browser may clear it when the disk is full
  void navigator.storage?.persist?.().catch(console.error)

  // ---- what public/sw.js asks for: map tiles, and the files of plugins

  navigator.serviceWorker?.addEventListener('message', ({ data, ports: [port] }: MessageEvent<{ tile?: { provider: string; z: number; x: number; y: number }; plugin?: string }>) => {
    if (!port) return
    if (data.tile) send('services', { tile: data.tile }, [port])
    else if (data.plugin !== undefined) void fileAt(`${dataDir}/plugins/${data.plugin}`).then((file) => port.postMessage({ file }), () => port.postMessage({ status: 404 }))
  })

  // ---- files dropped on the window, as the desktop app's preload script hands them over

  window.addEventListener('drop', (e) => {
    // both are asked for now: the event's items are gone once it is over
    const all = [...(e.dataTransfer?.items ?? [])].filter((i) => i.kind === 'file').map(async (i): Promise<Picked | null> => {
      const file = i.getAsFile()
      return (await (i as DataTransferItem & { getAsFileSystemHandle?(): Promise<FileSystemFileHandle | FileSystemDirectoryHandle | null> }).getAsFileSystemHandle?.()) ?? file
    })
    if (!all.length) return
    void Promise.all(all).then(async (found) => {
      const { paths } = await mounts.add(found.filter((h) => h !== null))
      window.postMessage({ type: 'tgcs:files', paths }, location.origin)
    }).catch(console.error)
  })

  return { connect: (attach) => connect(window, (name, port) => attach(name, portOf(port))) }
}
