/** A new version is put in place before the app opens. Titan Planner asks (its UpdateNotice.cs); by the maintainer, as Discord does. docs/adr/0006-packages-and-updates.md */
import type { Settings } from './settings.ts'
import type { Updater } from './updater.ts'

/** The small window that is there instead of the app meanwhile. */
export interface Splash {
  /** `percent` is -1 when unknown. `skip`: whether it can be skipped now */
  say(o: { text: string; detail?: string; percent: number; skip: boolean }): void
  /** the person skipped it, or closed the window */
  readonly skipped: AbortSignal
}
/** as long as the app waits for a host that does not answer */
const patience = 5000

/**
 * `devBuild`: what this one is, which it goes on with unless "Dev updates" says otherwise.
 * True when the app is on its way out, for the new one to start. Anything else opens the app that is there: no internet, a failure,
 * a skip. A version that was installed and isn't the one running is not tried again by itself, or the app would never open.
 */
export async function updateAtStart(updater: Pick<Updater, 'check' | 'download' | 'install' | 'replaceable'>, settings: Pick<Settings, 'bool' | 'get' | 'set'>, open: () => Splash, devBuild: boolean, wait = patience): Promise<boolean> {
  if (settings.bool('offline', false) || !settings.bool('update_at_start', true) || !(await updater.replaceable())) return false
  const splash = open()
  const { skipped } = splash
  try {
    splash.say({ text: 'Checking for updates', percent: -1, skip: true })
    const checking = updater.check(settings.bool('beta_updates', devBuild))
    checking.catch(() => undefined) // it may fail after it was given up
    const offered = (await Promise.race([checking, new Promise<undefined>((done) => {
      setTimeout(done, wait)
      skipped.addEventListener('abort', () => done(undefined), { once: true })
    })]))?.offered
    if (!offered || skipped.aborted || settings.get('update_tried') === offered.version) return false
    // a whole package is needed, which this copy can't put in place: the notice in the app says so
    if (!(await updater.replaceable())) return false
    const text = `Downloading ${offered.version}`
    splash.say({ text, percent: -1, skip: true })
    const { install } = await updater.download(skipped, (p) => splash.say({ text, detail: p.text, percent: p.percent, skip: true }))
    if (!install || skipped.aborted) return false
    splash.say({ text: `Installing ${offered.version}`, percent: -1, skip: false })
    settings.set({ update_tried: offered.version })
    await updater.install()
    return true
  } catch (e) {
    if (!skipped.aborted) console.warn(`Not updated: ${e instanceof Error ? e.message : String(e)}`)
    return false
  }
}
