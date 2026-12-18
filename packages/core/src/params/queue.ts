/**
 * The vehicles whose parameters are still to be downloaded in the background, in the order they will be, and what became
 * of each. TP Utilities/VehicleParamQueue.cs, and ParamWriteQueue.cs.
 */

/**
 * 'none': not known here; 'failed': the download with the dialog is left to do it; 'needs-manual': it can't be loaded in
 * the background, having no MAVFTP.
 */
export type ParamLoadState = 'none' | 'pending' | 'loading' | 'loaded' | 'failed' | 'needs-manual'
/** Downloads tried before a vehicle is given up on. */
const MAX_ATTEMPTS = 2

/** `P`, the port, and `V`, the vehicle, are told apart as objects: a reconnect makes a new vehicle under the same ids. */
export interface QueueEntry<P = unknown, V = unknown> {
  readonly port: P
  readonly sysid: number
  readonly compid: number
  readonly vehicle: V
  state: ParamLoadState
  attempts: number
}
export class VehicleParamQueue<P = unknown, V = unknown> {
  // every vehicle known, the pending ones in the order they will be downloaded
  #entries: QueueEntry<P, V>[] = []

  #find(port: P, sysid: number, compid: number): QueueEntry<P, V> | undefined {
    return this.#entries.find((e) => e.port === port && e.sysid === sysid && e.compid === compid)
  }
  /** Queues a vehicle, at the front if asked. One already known stays as it is, but for a pending one that is to go first. */
  enqueue(port: P, sysid: number, compid: number, vehicle: V, front = false): QueueEntry<P, V> {
    let entry = this.#find(port, sysid, compid)
    if (entry && entry.vehicle !== vehicle) {
      this.remove(entry)
      entry = undefined
    }
    if (entry && !(front && entry.state === 'pending')) return entry
    if (entry) this.remove(entry)
    entry ??= { port, sysid, compid, vehicle, state: 'pending', attempts: 0 }
    if (front) this.#entries.unshift(entry)
    else this.#entries.push(entry)
    return entry
  }
  /** Records a vehicle that something else is downloading (the connect), so it isn't queued as well. */
  track(port: P, sysid: number, compid: number, vehicle: V, state: ParamLoadState): QueueEntry<P, V> {
    const known = this.#find(port, sysid, compid)
    if (known) this.remove(known)
    const entry = { port, sysid, compid, vehicle, state, attempts: 0 }
    this.#entries.push(entry)
    return entry
  }
  /** The next vehicle to download, now loading. */
  dequeue(): QueueEntry<P, V> | undefined {
    const entry = this.#entries.find((e) => e.state === 'pending')
    if (entry) entry.state = 'loading'
    return entry
  }
  complete(entry: QueueEntry<P, V>): void {
    entry.state = 'loaded'
  }
  /** A failed download goes to the back of the queue, until it has had its attempts. */
  fail(entry: QueueEntry<P, V>): void {
    if (++entry.attempts >= MAX_ATTEMPTS) {
      entry.state = 'failed'
      return
    }
    entry.state = 'pending'
    if (this.remove(entry)) this.#entries.push(entry)
  }
  needsManual(entry: QueueEntry<P, V>): void {
    entry.state = 'needs-manual'
  }
  /** Puts one that was being downloaded back at the front, as if it hadn't been started. */
  requeue(entry: QueueEntry<P, V>): void {
    if (!this.remove(entry)) return
    entry.state = 'pending'
    this.#entries.unshift(entry)
  }
  remove(entry: QueueEntry<P, V>): boolean {
    const i = this.#entries.indexOf(entry)
    if (i >= 0) this.#entries.splice(i, 1)
    return i >= 0
  }
  /** Forgets a port's vehicles: it closed. */
  reset(port: P): void {
    this.#entries = this.#entries.filter((e) => e.port !== port)
  }
  stateOf(port: P, sysid: number, compid: number, vehicle: V): ParamLoadState {
    const entry = this.#find(port, sysid, compid)
    return entry?.vehicle === vehicle ? entry.state : 'none'
  }
  get pendingCount(): number {
    return this.#entries.filter((e) => e.state === 'pending').length
  }
}

type Waiting = Map<string, { value: number; done: ((ok: boolean) => void)[] }>

/**
 * Writes one at a time in the order they were queued. A value queued again before its write starts takes the pending
 * one's place, so stepping through a list only writes where it stopped. A write with a delay waits until none has been
 * queued for that long. Each is told whether the vehicle confirmed it, and nothing is sent twice.
 */
export class ParamWriteQueue {
  #write: (name: string, value: number) => Promise<unknown>
  #pending: Waiting = new Map()
  #delayed: Waiting = new Map()
  #timer: ReturnType<typeof setTimeout> | undefined
  #running = false

  /** `write` rejects, or gives false, where the vehicle doesn't confirm. One queue for each vehicle. */
  constructor(write: (name: string, value: number) => Promise<unknown>) {
    this.#write = write
  }
  write(name: string, value: number, delayMs = 0): Promise<boolean> {
    return new Promise((resolve) => {
      this.#put(delayMs > 0 ? this.#delayed : this.#pending, name, value, [resolve])
      if (delayMs <= 0) return void this.#run()
      clearTimeout(this.#timer)
      this.#timer = setTimeout(() => this.flush(), delayMs)
    })
  }
  /** Sends the delayed writes now, as when the page that made them closes. */
  flush(): void {
    clearTimeout(this.#timer)
    const delayed = [...this.#delayed]
    this.#delayed.clear()
    for (const [name, { value, done }] of delayed) this.#put(this.#pending, name, value, done)
    void this.#run()
  }
  #put(to: Waiting, name: string, value: number, done: ((ok: boolean) => void)[]): void {
    const known = to.get(name)
    if (known) {
      known.value = value
      known.done.push(...done)
    } else to.set(name, { value, done })
  }
  async #run(): Promise<void> {
    if (this.#running) return
    this.#running = true
    for (let next = this.#pending.entries().next().value; next; next = this.#pending.entries().next().value) {
      const [name, { value, done }] = next
      this.#pending.delete(name)
      const ok = await Promise.resolve().then(() => this.#write(name, value)).then((r) => r !== false, () => false)
      for (const f of done) f(ok)
    }
    this.#running = false
  }
}

/** How far a parameter download is. TP ParamLoadProgress.cs. */
export class ParamLoadProgress {
  /** 'ftp': the whole list as one file; 'list': a message each */
  method: 'unknown' | 'ftp' | 'list' = 'unknown'
  stage: 'starting' | 'ftp-opening' | 'ftp-downloading' | 'listing' | 'done' = 'starting'
  received = 0
  /** 0 until the vehicle says */
  total = 0
  #file = -1

  ftpRequested(): void {
    this.method = 'ftp'
    this.stage = 'ftp-opening'
  }
  /** -1 while it is being opened */
  fileProgress(percent: number): void {
    if (percent < 0) return
    this.stage = 'ftp-downloading'
    this.#file = Math.min(100, percent)
  }
  fileReceived(count: number): void {
    this.total = count
    this.finished(count)
  }
  listRequested(): void {
    this.method = 'list'
    this.stage = 'listing'
  }
  got(received: number, total: number): void {
    this.received = received
    this.total = total
  }
  finished(count: number): void {
    this.received = count
    this.stage = 'done'
  }
  /** 0 to 100; -1 while there is nothing to measure it by */
  get percent(): number {
    switch (this.stage) {
      case 'done': return 100
      case 'ftp-downloading': return this.#file
      case 'listing': return this.total > 0 ? Math.min(100, Math.trunc((this.received * 100) / this.total)) : -1
      default: return -1
    }
  }
  /** 0.4 s, 12 s, 1:05 */
  static duration(seconds: number): string {
    const s = Math.max(0, seconds)
    if (s < 10) return `${s.toFixed(1)} s`
    return s < 60 ? `${Math.trunc(s)} s` : `${Math.trunc(s / 60)}:${String(Math.trunc(s % 60)).padStart(2, '0')}`
  }
}
