import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, nativeTheme, MessageChannelMain } from 'electron'
import type { ServicesPort, ToServices } from '../shared/ports.ts'
import { start } from './code.ts'
import { besideApp, folders } from './desktop.ts'
import { catchErrors, underTest } from './errors.ts'
import { Flashing } from './flashing.ts'
import { Host } from './hosts.ts'
import { AppLog, clearLogs, errorLogs, logLimit } from './logging.ts'
import { Launches, ownArguments } from './launch.ts'
import { setMenu } from './menu.ts'
import { createUpdater, keepCrashes } from './platform.ts'
import { registerSchemes, serveApp, serveTiles } from './protocols.ts'
import { lockDown } from './security.ts'
import { servicesConfig } from '@tgcs/core/api/services-config.ts'
import { parseTpConfig, Settings } from './settings.ts'
import { openSplash } from './splash.ts'
import { updateAtStart } from './start-update.ts'
import { devBuild, version } from './version.ts'
import { colors, Windows } from './windows.ts'

// the tests run beside an installed copy, with settings and logs of their own
const userData = process.env['TGCS_USER_DATA']
if (userData) {
  app.setPath('userData', userData)
  app.setPath('documents', userData)
} else if (underTest) {
  console.error('TGCS_TEST needs TGCS_USER_DATA: a test must not use the real settings')
  process.exit(1)
}
/** Settings a build comes with: TP's custom.config.xml beside the app. */
function builtIn(): Record<string, string> {
  try {
    return parseTpConfig(readFileSync(besideApp('custom.config.xml'), 'utf8'))
  } catch {
    return {}
  }
}
/** What comes with the app besides its code: SITL's files. Beside the source until it is packaged. */
function resources(): string {
  if (app.isPackaged) return process.resourcesPath
  return ['..', '../..'].map((up) => join(import.meta.dirname, up, 'resources')).find((d) => existsSync(d)) ?? ''
}
keepCrashes()
catchErrors(join(app.getPath('userData'), 'main-errors.log'))
if (underTest && process.platform === 'darwin') {
  app.setActivationPolicy('prohibited')
  app.dock?.hide()
}

const launches = new Launches()
launches.add(ownArguments(), process.cwd())
// macOS hands over a document this way, before the app is ready too
app.on('open-file', (e, path) => {
  e.preventDefault()
  launches.add([path], '/')
})
// Windows shows a window in the taskbar with the icon of the Start menu's shortcut that has its identity: run from source
// beside an installed copy, that was the installed one's icon, whatever this tree's is. So from source it has its own, and
// the taskbar takes the window's icon (windows.ts)
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? 'com.titandynamics.titangcs' : 'com.titandynamics.titangcs.source')

// the arguments go along whole: in the event's own, Chromium puts switches between them
if (!app.requestSingleInstanceLock({ args: ownArguments(), folder: process.cwd() })) {
  start()?.works() // the one that runs is asked, whatever it is
  app.quit()
} else {
  registerSchemes()
  app.on('second-instance', (_e, _argv, _folder, data) => {
    const { args, folder } = data as { args: string[]; folder: string }
    launches.add(args, folder)
  })
  let starting = true, quitting = false
  app.on('before-quit', () => {
    quitting = true
    start()?.works()
  })
  void app.whenReady().then(async () => {
    clearLogs(app.getPath('userData'), [errorLogs], logLimit)
    const log = new AppLog(join(app.getPath('userData'), 'app-logs'))
    log.followConsole()
    const settings = new Settings(join(app.getPath('userData'), 'settings.json'), builtIn())
    const follow = () => {
      // the theme can be light by itself: its text says so
      const mode = settings.get('ui_theme'), text = / #([\da-f]{2})/i.exec(settings.get('ui_colors') ?? '')?.[1]
      nativeTheme.themeSource = mode === 'system' ? 'system' : text ? (Number.parseInt(text, 16) < 128 ? 'light' : 'dark') : mode === 'light' ? 'light' : 'dark'
      log.debug = settings.bool('debug_log', false)
    }
    follow()
    settings.onChange(follow)

    lockDown()
    setMenu()
    app.setAboutPanelOptions({ applicationVersion: version(), version: '' })
    // not when it was started to open a file: the new one would not know of it
    let splash: ReturnType<typeof openSplash> | undefined
    if (launches.empty && await updateAtStart(createUpdater(settings), settings, () => (splash = openSplash(colors(settings))), devBuild)) return
    if (quitting) return
    const flashing = new Flashing()
    const windows = new Windows(settings, log, launches, flashing)
    // the link host reads the ground for vehicles that ask for it (TERRAIN_REQUEST), from the services' elevation folder
    const link = new Host('link', 'linkhost.mjs', (n) => windows.hostDown(n), (n) => windows.hostRestarted(n), () => [folders(settings).dataDir, servicesConfig(settings).offline ? 'offline' : 'online'])
    const services = new Host('services', 'services.mjs', (n) => {
      tiles.fail()
      windows.hostDown(n)
    }, (n) => windows.hostRestarted(n), () => [...Object.values(folders(settings)), resources()])
    const configure = () => services.send({ configure: servicesConfig(settings) } satisfies ToServices)
    // each has to have the newest of the other
    const giveVideo = () => {
      if (!link.running || !services.running) return
      const { port1, port2 } = new MessageChannelMain()
      services.connect(port1)
      link.connect(port2, { services: true } satisfies ServicesPort)
    }
    services.onStart = () => {
      configure()
      giveVideo()
    }
    configure()
    settings.onChange(configure)
    const tiles = serveTiles(services)
    for (const h of [link, services]) h.onFlashing = (busy) => flashing.set(h.name, busy)
    // the link host keeps off the serial ports while the services write to a board; of its own writing it knows
    const tellLink = () => link.send({ flashing: flashing.by('services') })
    flashing.onChange = tellLink
    link.onStart = () => {
      tellLink()
      giveVideo()
    }
    giveVideo()
    app.on('before-quit', (e) => {
      if (!flashing.allows(undefined, () => app.quit())) e.preventDefault()
    })
    for (const h of [link, services]) h.onOutput = (text, error) => log.write(h.name, error ? 'error' : 'info', text)
    windows.setHosts([link, services])
    serveApp(join(folders(settings).dataDir, 'plugins'))
    app.once('browser-window-created', (_e, win) => win.webContents.once('did-finish-load', () => start()?.works()))
    windows.openMain(Object.fromEntries(new URLSearchParams(process.env['TGCS_QUERY'] ?? '')))
    starting = false
    splash?.close()

    app.on('second-instance', () => windows.focusMain())
    app.on('activate', () => windows.focusMain())
    let stopped = false
    app.on('will-quit', (e) => {
      if (stopped) return
      e.preventDefault()
      stopped = true
      void Promise.all([link.stop(), services.stop()]).then(() => log.close()).finally(() => app.quit())
    })
    Object.assign(globalThis, { tgcsHosts: { link, services } }) // for the end-to-end tests, which can evaluate in main
  })
  // a ground station without a window is no use, on macOS too
  app.on('window-all-closed', () => { if (!starting) app.quit() })
}
