/** What Electron's main process does for a window, done by the page: settings, files, windows. apps/desktop/src/main/desktop.ts */
import path from 'path-browserify'
import { desktopMethods, type DesktopEvents, type LogLine } from '@tgcs/core/api/desktop.ts'
import { serve, type Port, type Server } from '@tgcs/core/rpc/index.ts'
import { dataDir, fileAt, makeFolder } from './files.ts'
import { download, pickFiles, pickFolder, pickSave, type Mounts } from './pick.ts'
import type { Settings } from './settings.ts'
import { system } from './system.ts'
import { prepareThemes, readOwnThemes } from './themes.ts'

declare const TGCS_VERSION: string
export const logDir = `${dataDir}/logs`
const notHere = (what: string) => () => { throw new Error(`${what} in the desktop app only.`) }
/** "Chrome 143" */
export function browserName(agent = navigator.userAgent): string {
  const [, name = 'Browser', version = ''] = /\b(Edg|OPR|Firefox|Chrome)\/(\d+)/.exec(agent.replace(/Chrome(?=.*\b(?:Edg|OPR)\/)/, '')) ?? []
  return `${({ Edg: 'Edge', OPR: 'Opera' } as Record<string, string>)[name] ?? name} ${version}`.trim()
}

export interface DesktopParts {
  settings: Settings
  mounts: Mounts
  lines: LogLine[]
  /** shows a folder of the browser's storage, in the main window */
  showFolder(path: string): void
  flashing(): boolean
}
/** A page that came by http has no clipboard of its own. */
async function copy(win: Window, text: string): Promise<void> {
  const board = win.navigator.clipboard as Clipboard | undefined
  if (board) return board.writeText(text)
  const box = win.document.createElement('textarea')
  box.value = text
  win.document.body.append(box)
  box.select()
  const done = win.document.execCommand('copy')
  box.remove()
  if (!done) throw new Error('The browser does not allow copying on this page')
}
/** `win`: the window it is for, whose press lets a file be picked. */
export function serveDesktop(port: Port, win: Window, { settings, mounts, lines, showFolder, flashing }: DesktopParts): Server<DesktopEvents> {
  let awake: Promise<WakeLockSentinel> | undefined
  const one = async (all: Awaited<ReturnType<typeof pickFiles>>): Promise<string | null> => (all?.length ? (await mounts.add(all.slice(0, 1))).paths[0]! : null)
  return serve<typeof desktopMethods, DesktopEvents>(port, desktopMethods, {
    'app.info': () => ({ version: TGCS_VERSION, platform: system(), runtime: browserName(), dataDir, logDir, appLogDir: '' }),
    'app.takeLaunches': () => [],
    'settings.all': () => settings.all(),
    'settings.set': ({ values }) => settings.set(values),
    'profiles.list': () => ({ names: settings.profiles(), current: settings.profile }),
    'profiles.save': ({ name }) => settings.saveAs(name),
    'profiles.load': ({ name }) => settings.load(name),
    'settings.reset': () => {
      if (flashing()) throw new Error('A board or radio is being flashed. Wait until it is done.')
      settings.reset()
      window.location.reload()
    },
    'layout.custom': () => null,
    'themes.list': () => readOwnThemes(),
    'log.recent': () => [...lines],

    'file.open': async ({ filters }) => {
      const at = await one(await pickFiles(filters, false))
      return at === null ? null : { name: path.basename(at), path: at, text: await (await fileAt(at)).text() }
    },
    'file.openFiles': async ({ filters, multiple }) => {
      // the browser doesn't give the files beside a shape file: they are picked with it
      const shape = filters.some((f) => f.extensions.includes('shp'))
      const all = await pickFiles(shape ? filters.map((f) => ({ ...f, extensions: [...f.extensions, 'dbf', 'prj', 'cpg'] })) : filters, multiple || shape)
      if (!all?.length) return null
      const { folder, paths } = await mounts.add(all)
      return { folder, files: await Promise.all(paths.map(async (p) => ({ name: path.basename(p), data: new Uint8Array(await (await fileAt(p)).arrayBuffer()) }))) }
    },
    'file.read': async ({ path: p }) => ({ name: path.basename(p), data: new Uint8Array(await (await fileAt(p)).arrayBuffer()) }),
    'file.save': async ({ name, filters, text, byExtension, data }) => {
      const to = await pickSave(name, filters)
      if (to === null) return null
      const as = to?.name ?? name
      const blob = new Blob([(data as Uint8Array<ArrayBuffer> | undefined) ?? byExtension?.[path.extname(as).slice(1).toLowerCase()] ?? text])
      if (!to) {
        download(as, blob)
        return { path: as }
      }
      const out = await to.createWritable()
      await out.write(blob)
      await out.close()
      return { path: (await mounts.add([to])).paths[0]! }
    },
    'file.choosePath': async ({ filters, directory, save }) => {
      if (directory) {
        const folder = await pickFolder()
        return folder && (await mounts.add([folder])).paths[0]!
      }
      if (save === undefined) return one(await pickFiles(filters, false))
      const to = await pickSave(save, filters)
      if (to === undefined) throw new Error('This browser has no window to choose where to save. Use Chrome or Edge, or the desktop app.')
      return to && one([to])
    },
    'file.choosePaths': async ({ filters }) => {
      const all = await pickFiles(filters, true)
      return all?.length ? (await mounts.add(all)).paths : []
    },

    'window.popOut': ({ view, title, width, height }) => {
      const query = new URLSearchParams({ view, title })
      // one for each view: asked for again, it comes to the front
      const opened = win.open(`${location.pathname}?${query}`, `tgcs:${view}`, `popup,width=${Math.round(width)},height=${Math.round(height)}`)
      if (!opened) throw new Error('The browser blocked the window. Allow pop-ups for this site.')
      opened.focus()
    },
    // a browser's windows show what they are asked for themselves (ui windows/WindowHost.tsx)
    'window.inMain': () => undefined,
    'window.fullScreen': async ({ on }) => {
      const next = on ?? win.document.fullscreenElement === null
      if (next) await win.document.documentElement.requestFullscreen()
      else if (win.document.fullscreenElement) await win.document.exitFullscreen()
      return next
    },
    'shell.openExternal': ({ url }) => void win.open(url, '_blank', 'noopener,noreferrer'),
    'shell.showItem': ({ path: p }) => showFolder(p),
    'shell.openDataFolder': async ({ folder }) => {
      if (folder === 'themes') await prepareThemes()
      else await makeFolder(`${dataDir}/${folder}`)
      showFolder(`${dataDir}/${folder}`)
    },
    'clipboard.write': ({ text }) => copy(win, text),
    // the browser shows its own list, and a website opens in a tab of its own
    'bluetooth.choose': () => undefined,
    'webview.show': notHere('Websites are shown inside the app'),
    'webview.hide': () => undefined,
    'webview.reload': () => undefined,
    'webview.choose': () => undefined,
    // the server has the newest one
    'update.check': notHere('Updates are installed'),
    'update.download': notHere('Updates are installed'),
    'update.install': notHere('Updates are installed'),
    'import.look': notHere('Titan Planner’s settings are imported'),
    'import.run': notHere('Titan Planner’s settings are imported'),
    'app.stayAwake': async ({ on }) => {
      if (on && 'wakeLock' in navigator) await (awake ??= navigator.wakeLock.request('screen'))
      else {
        const lock = await awake?.catch(() => undefined)
        awake = undefined
        await lock?.release()
      }
    },
  })
}
