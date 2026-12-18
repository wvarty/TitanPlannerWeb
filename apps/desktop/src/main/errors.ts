import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { inspect } from 'node:util'
import { app, dialog } from 'electron'

/** Set by the end-to-end tests only: windows are not shown, and an error in main ends the app instead of opening a window about it. */
export const underTest = process.env['TPN_TEST'] === '1'
const kept = 1024 * 1024

/** Appends to the file, which starts again at a megabyte with the old one beside it. */
export function logError(file: string, what: string, error: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > kept) renameSync(file, `${file}.old`)
  appendFileSync(file, `${new Date().toISOString()} ${what}\n${inspect(error)}\n\n`)
}

/**
 * An error nobody caught in main: to stderr, to a file in userData, and to the person, as Electron would show it. The app
 * goes on, as it does without this: a vehicle may be flying, and its link is in another process.
 */
export function catchErrors(file: string): void {
  let showing = false
  const caught = (what: string, show: boolean) => (error: unknown) => {
    console.error(what, error)
    if (underTest) {
      app.exit(1)
      return
    }
    try {
      logError(file, what, error)
    } catch (e) {
      console.error('The error could not be logged', e)
    }
    // one window, however fast they come
    if (!show || showing) return
    showing = true
    const text = `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n\nThis was written to ${file}`
    if (!app.isReady()) dialog.showErrorBox('Titan Planner Next: something went wrong', text)
    else void dialog.showMessageBox({ type: 'error', title: 'Titan Planner Next', message: 'Something went wrong', detail: text }).finally(() => {
      showing = false
    })
  }
  process.on('uncaughtException', caught('Uncaught exception in main', true))
  process.on('unhandledRejection', caught('Unhandled rejection in main', false))
}
