import { join } from 'node:path'
import { app, utilityProcess, type MessagePortMain, type UtilityProcess } from 'electron'

export type HostName = 'link' | 'services'

/** A child process that is started again when it dies, after a wait that grows while it keeps dying. */
export class Host {
  readonly name: HostName
  readonly #entry: string
  readonly #onDown: (name: HostName) => void
  readonly #onRestart: (name: HostName) => void
  readonly #args: () => string[]
  #child: UtilityProcess | undefined
  #deaths = 0
  #stopped = false

  constructor(name: HostName, entry: string, onDown: (name: HostName) => void, onRestart: (name: HostName) => void, args: () => string[] = () => []) {
    this.name = name
    this.#entry = join(import.meta.dirname, entry)
    this.#onDown = onDown
    this.#onRestart = onRestart
    this.#args = args
    this.#start()
  }

  #start(): void {
    const started = Date.now()
    const child = utilityProcess.fork(this.#entry, this.#args(), { serviceName: `Titan Planner ${this.name}`, stdio: 'pipe' })
    this.#child = child
    for (const [out, from] of [[process.stdout, child.stdout], [process.stderr, child.stderr]] as const) from?.on('data', (d: Buffer) => {
      out.write(d)
      this.onOutput?.(d.toString(), out === process.stderr)
    })
    this.onStart?.()
    child.on('message', (m: unknown) => {
      if (typeof m === 'object' && m !== null && 'flashing' in m) this.onFlashing?.(m.flashing === true)
      else this.onMessage?.(m)
    })
    child.on('exit', (code) => {
      this.#child = undefined
      if (this.#stopped) return
      console.error(`The ${this.name} process ended with code ${code}`)
      this.#deaths = Date.now() - started > 30_000 ? 1 : this.#deaths + 1
      this.onFlashing?.(false)
      this.#onDown(this.name)
      setTimeout(() => {
        if (this.#stopped) return
        this.#start()
        this.#onRestart(this.name)
      }, Math.min(10_000, 125 * 2 ** this.#deaths))
    })
  }

  /** what it writes to its console */
  onOutput: ((text: string, error: boolean) => void) | undefined
  onMessage: ((message: unknown) => void) | undefined
  /** it began or ended writing to a board or radio */
  onFlashing: ((busy: boolean) => void) | undefined
  /** what it is to be told before anything else, each time it starts */
  onStart: (() => void) | undefined

  get running(): boolean {
    return this.#child !== undefined
  }
  get pid(): number | undefined {
    return this.#child?.pid
  }
  /** Gives the process one end of a window's channel. */
  connect(port: MessagePortMain, what: unknown = null): void {
    this.#child?.postMessage(what, [port])
  }
  send(message: unknown): void {
    this.#child?.postMessage(message)
  }
  /** Asks it to end: to close its logs and what it started. It is killed if it has not in three seconds. */
  stop(): Promise<void> {
    this.#stopped = true
    const child = this.#child
    if (!child) return Promise.resolve()
    return new Promise((done) => {
      const late = setTimeout(() => child.kill(), 3000)
      child.once('exit', () => {
        clearTimeout(late)
        done()
      })
      child.postMessage({ stop: true })
    })
  }
}

app.on('child-process-gone', (_e, d) => {
  if (d.reason !== 'clean-exit') console.error(`${d.name ?? d.type}: ${d.reason} (${d.exitCode})`)
})
