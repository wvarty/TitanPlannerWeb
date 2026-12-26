import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { app } from 'electron'
import { parseCommandLine, type LaunchRequest } from '@tgcs/core/link/command-line.ts'

const isFile = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isFile() === true
/** The arguments that are the person's: not the program, nor the app's folder when it isn't packaged. */
export const ownArguments = (): string[] => process.argv.slice(1).filter((a) => app.isPackaged || resolve(a) !== import.meta.filename)

/** What the app was started, or asked while running, to open. The main window takes it once it can. */
export class Launches {
  #waiting: LaunchRequest[] = []
  onAdd: (() => void) | undefined

  add(args: readonly string[], folder: string): void {
    const request = parseCommandLine(args, (a) => {
      const path = resolve(folder, a)
      return isFile(path) ? path : undefined
    })
    if (!Object.keys(request).length) return
    this.#waiting.push(request)
    this.onAdd?.()
  }
  get empty(): boolean { return this.#waiting.length === 0 }
  take(): LaunchRequest[] {
    return this.#waiting.splice(0)
  }
}
