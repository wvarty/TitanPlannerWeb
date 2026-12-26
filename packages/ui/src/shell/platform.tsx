/** The main window's part of what the desktop app does: the import of TP's settings, the notice of an update, staying awake. */
import type { ImportOffer, ImportProgress, UpdateCheck } from '@tgcs/core/api/platform.ts'
import { create } from 'zustand'
import { ConfirmDialog, ProgressDialog } from '../components/index.ts'
import { ask, confirm, showError, showMessage } from '../components/dialogs.tsx'
import { toast } from '../components/toasts.ts'
import { inBrowser } from '../stores/browser.ts'
import { offerDemo } from '../sitl/DemoFlight.tsx'
import { desktop, link, services } from '../stores/clients.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'
import { readField, useLinks, useVehicles } from '../stores/vehicles.ts'

/** Something long, in a window with its Cancel. Undefined when it was canceled; its error is thrown. */
async function withProgress<T>(title: string, run: (signal: AbortSignal, onProgress: (p: ImportProgress) => void) => Promise<T>): Promise<T | undefined> {
  const abort = new AbortController()
  const useProgress = create<ImportProgress>(() => ({ text: title, percent: -1 }))
  function Shown() {
    return <ProgressDialog title={title} {...useProgress()} onCancel={() => abort.abort()} />
  }
  let close: () => void = () => undefined
  void ask<void>((done) => {
    close = () => done()
    return <Shown />
  })
  try {
    return await run(abort.signal, (p) => useProgress.setState(p))
  } catch (e) {
    if (abort.signal.aborted) return undefined
    throw e
  } finally {
    close()
  }
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
/** Asked once, as the app is first started beside Titan Planner. DataFolderMigration.cs */
async function offerImport(): Promise<void> {
  const found = await desktop.call('import.offer', {})
  if (!found) return
  const yes = await ask<boolean>((done) => (
    <ConfirmDialog title="Import from Titan Planner" action="Import" cancel="Don't Import" onAnswer={done}
      text={`Titan Planner's settings were found in\n${found.folder}\n\nImport ${what(found)}? Titan Planner's own files are not changed. You can also import later, from HELP.`} />
  ))
  if (yes) await runImport(found)
  else await desktop.call('import.decline', {})
}
const what = (o: ImportOffer) => [count(o.settings, 'setting'), ...(o.profiles.length ? [count(o.profiles.length, 'profile')] : [])].join(' and ')
async function runImport({ folder }: ImportOffer): Promise<void> {
  const r = await withProgress('Importing from Titan Planner', (signal, onProgress) => desktop.call('import.run', { folder }, { signal, onProgress }))
  if (!r) return void toast({ title: 'The import was canceled', text: 'Import again from HELP to go on with it.' })
  const did = [`${count(r.settings, 'setting')}${r.profiles.length ? `, ${count(r.profiles.length, 'profile')} (${r.profiles.join(', ')})` : ''} and ${count(r.files, 'file')} were imported.`,
    ...(r.failed ? [`${count(r.failed, 'file')} could not be copied. Import again to try once more.`] : []), 'Some settings count from the next start.']
  await showMessage('Import from Titan Planner', did.join('\n'))
}
export async function importFromFolder(): Promise<void> {
  try {
    const folder = await desktop.call('file.choosePath', { title: "Choose Titan Planner's folder (Documents\\TitanPlanner)", filters: [], directory: true })
    if (folder === null) return
    const found = await desktop.call('import.look', { folder })
    if (await confirm({ title: 'Import from Titan Planner', text: `Import ${what(found)}, and the files in this folder that are not here yet? Settings of the same names are replaced. Titan Planner's own files are not changed.`, action: 'Import' })) await runImport(found)
  } catch (e) {
    await showError('Import from Titan Planner', e)
  }
}

/** 'release' for a build from main: apps/desktop/scripts/build.ts */
declare const TGCS_CHANNEL: string | undefined
/** "Dev updates" as long as nobody chose: a development build goes on with development builds, a release with releases. */
export const devUpdates = typeof TGCS_CHANNEL === 'string' && TGCS_CHANNEL !== 'release'

/** What the last check said: shown by the Updates card. */
export const useUpdate = create<{ check?: UpdateCheck | undefined; checking: boolean }>(() => ({ checking: false }))
export async function checkForUpdate(): Promise<UpdateCheck | undefined> {
  useUpdate.setState({ checking: true })
  try {
    const check = await desktop.call('update.check', { dev: readSetting('beta_updates', devUpdates) })
    useUpdate.setState({ check })
    return check
  } finally {
    useUpdate.setState({ checking: false })
  }
}
export async function update(): Promise<void> {
  const offered = useUpdate.getState().check?.offered
  if (!offered) return
  const armed = () => Object.keys(useVehicles.getState().vehicles).some((v) => readField<boolean>('armed', v))
  try {
    const got = await withProgress(`Downloading ${offered.version}`, (signal, onProgress) => desktop.call('update.download', {}, { signal, onProgress }))
    if (!got) return
    if (!got.install) {
      await showMessage('Update', `Version ${offered.version} was downloaded. This copy of TitanGCS can't replace itself: close it, and install or unpack the file in its place.\n\n${got.file}`)
      return await desktop.call('shell.showItem', { path: got.file })
    }
    if (armed()) return await showMessage('Update', 'A vehicle is armed. Install the update when it is disarmed.')
    if (!(await confirm({ title: 'Install the update', text: 'Updating closes TitanGCS, installs the new version and starts it again. Links to vehicles are closed.', action: 'Install' }))) return
    if (armed()) return await showMessage('Update', 'A vehicle is armed. Install the update when it is disarmed.')
    await desktop.call('update.install', {})
  } catch (e) {
    await showError('Update Failed', e)
  }
}
/** TP Program.cs, Update.CheckForUpdate at startup: once a day, and silent when there is none. */
async function lookOnceADay(): Promise<void> {
  const today = new Date().toDateString()
  if (readSetting('offline', false) || (!readSetting('beta_updates', devUpdates) && readSetting('update_check', '') === today)) return
  writeSetting('update_check', today)
  const check = await checkForUpdate().catch((e: unknown) => console.info(`No look for updates: ${e instanceof Error ? e.message : String(e)}`))
  if (check?.offered) toast({
    key: 'update', duration: 20_000, title: check.offered.dev ? 'A new Dev build is available' : `TitanGCS ${check.offered.version} is available`,
    text: check.offered.changes[0], action: { label: 'Update', run: () => void update() },
  })
}

/** On the first start alone, which is before the window's place was ever kept; and not over a vehicle that is there already. */
async function welcome(): Promise<void> {
  const asked = new URLSearchParams(location.search).has('welcome')
  if (!asked && (readSetting('welcomed', false) || readSetting('MainWidth', 0) > 0 || (await desktop.call('app.info', {})).test)) return
  if (Object.keys(useLinks.getState().links).length > 0) return
  writeSetting('welcomed', true)
  // what it starts goes on by itself
  await offerDemo()
}

export function startPlatform(): void {
  // a page that is reloaded takes its calls with it; main asks (main/flashing.ts) when this holds it back
  const busy = new Set<string>()
  const follows = (from: string) => (on: boolean) => void (on ? busy.add(from) : busy.delete(from))
  link.on('firmwareBusy', follows('link'))
  services.on('firmwareBusy', follows('services'))
  link.onAttach((restarted) => restarted && busy.delete('link'))
  services.onAttach((restarted) => restarted && busy.delete('services'))
  window.addEventListener('beforeunload', (e) => busy.size > 0 && e.preventDefault())
  let awake = false
  const follow = () => {
    const armed = Object.keys(useVehicles.getState().vehicles).some((v) => readField<boolean>('armed', v))
    if (armed === awake) return
    awake = armed
    desktop.call('app.stayAwake', { on: armed }).catch(console.error)
  }
  setInterval(follow, 2000)
  // the server has the newest version, and the browser no folder of Titan Planner's
  if (!inBrowser) void offerImport().catch((e: unknown) => showError('Import from Titan Planner', e)).then(welcome).then(lookOnceADay)
}
