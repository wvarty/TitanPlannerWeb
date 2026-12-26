/** What main does for the app as a whole, whichever window asks: updates, the import, staying awake. */
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { app, crashReporter, net, powerSaveBlocker } from 'electron'
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import type { platformMethods } from '@tgcs/core/api/platform.ts'
import { start } from './code.ts'
import type { Flashing } from './flashing.ts'
import { Importer } from './import.ts'
import { clearLogs, logLimit } from './logging.ts'
import type { Settings } from './settings.ts'
import { updateAddress, Updater } from './updater.ts'
import { underTest } from './errors.ts'
import { version } from './version.ts'

declare const TGCS_UPDATE_URL: string
/** What an update takes the place of; undefined for one that is run from a folder, as the portable Windows zip is. */
function installed(): string | undefined {
  if (!app.isPackaged) return undefined
  const exe = app.getPath('exe')
  if (process.platform === 'darwin') return dirname(dirname(dirname(exe)))
  if (process.platform === 'linux') return process.env['APPIMAGE']
  return existsSync(join(dirname(exe), 'Uninstall TitanGCS.exe')) ? exe : undefined
}

/** Dumps of crashes stay on this computer, and are cleared as the logs are. Before anything else starts. */
export function keepCrashes(): void {
  const folder = join(app.getPath('userData'), 'crashes')
  app.setPath('crashDumps', folder)
  crashReporter.start({ uploadToServer: false })
  // where crashpad puts them, on macOS and Linux, then on Windows
  for (const f of ['completed', 'pending', 'new', 'reports']) if (existsSync(join(folder, f))) clearLogs(join(folder, f), [/\.(dmp|meta|lock)$/], logLimit)
}

export function createUpdater(settings: Settings): Updater {
  const code = start()
  return new Updater({
    address: () => settings.get('update_url') ?? updateAddress(TGCS_UPDATE_URL, app.isPackaged, underTest),
    version: version(), folder: join(app.getPath('userData'), 'update'), fetch: ((url: string, o: RequestInit) => net.fetch(url, o)) as typeof fetch,
    installed: installed(), code: code && { folder: code.folder, app: { shell: code.shell, version: code.version }, running: import.meta.dirname },
    restart(program, by = 'app') {
      if (underTest) return app.quit()
      // Windows' installer opens the new one itself, once this one is gone; an update of the code has no installer
      if (by === 'app') app.relaunch(program ? { execPath: program, args: [] } : { args: [] })
      app.quit()
    },
  })
}

export function platformHandlers(settings: Settings, dataDir: string, flashing: Flashing): Handlers<typeof platformMethods> {
  const updater = createUpdater(settings)
  const importer = new Importer(settings, app.getPath('documents'), dataDir)
  // TP MainV2.cs: the computer does not sleep while the app is open; here the screen stays on too while a vehicle is armed
  powerSaveBlocker.start('prevent-app-suspension')
  let screen: number | undefined
  return {
    'update.check': ({ dev }) => updater.check(dev),
    'update.download': (_p, { signal, progress }) => updater.download(signal, progress),
    'update.install': () => {
      flashing.refuse()
      return updater.install()
    },
    'import.offer': () => importer.offer(),
    'import.look': ({ folder }) => importer.look(folder),
    'import.run': ({ folder }, { signal, progress }) => importer.run(folder, signal, progress),
    'import.decline': () => importer.decline(),
    'app.stayAwake': ({ on }) => {
      if (on) screen ??= powerSaveBlocker.start('prevent-display-sleep')
      else if (screen !== undefined) {
        powerSaveBlocker.stop(screen)
        screen = undefined
      }
    },
  }
}
