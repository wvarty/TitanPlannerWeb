import { dialog, type BrowserWindow } from 'electron'
import type { HostName } from './hosts.ts'

/** Whether a board or radio is being written to, and the question before anything that would cut it short. */
export class Flashing {
  readonly #busy = new Set<HostName>()
  #insisted = false
  #asking = false
  onChange: (() => void) | undefined

  set(host: HostName, busy: boolean): void {
    if (busy) this.#busy.add(host)
    else this.#busy.delete(host)
    if (!this.#busy.size) this.#insisted = false
    this.onChange?.()
  }
  get busy(): boolean { return this.#busy.size > 0 }
  by(host: HostName): boolean { return this.#busy.has(host) }

  /** True when it may go on now. Otherwise the person is asked, and `again` does it if they insist. */
  allows(win: BrowserWindow | undefined, again: () => void): boolean {
    if (!this.busy || this.#insisted) return true
    if (this.#asking) return false
    this.#asking = true
    const box = {
      type: 'warning' as const, title: 'Firmware', message: 'A board or radio is being flashed.',
      detail: 'Stopping now can leave it without firmware. Wait until it is done.', buttons: ['Keep Flashing', 'Stop Anyway'], defaultId: 0, cancelId: 0, noLink: true,
    }
    void (win ? dialog.showMessageBox(win, box) : dialog.showMessageBox(box)).then(({ response }) => {
      if (response !== 1) return
      // it may have ended while the question stood
      this.#insisted = this.busy
      again()
    }).catch(console.error).finally(() => (this.#asking = false))
    return false
  }
  /** For what ends the app without its windows being asked. */
  refuse(): void {
    if (this.busy) throw new Error('A board or radio is being flashed. Wait until it is done.')
  }
}
