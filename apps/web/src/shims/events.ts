/** node:events, as far as it is used here. */
type Listener = (...args: never[]) => void

export class EventEmitter {
  #listeners = new Map<string, { call: Listener; once: boolean }[]>()

  on(event: string, call: Listener): this {
    this.#listeners.set(event, [...(this.#listeners.get(event) ?? []), { call, once: false }])
    return this
  }
  once(event: string, call: Listener): this {
    this.#listeners.set(event, [...(this.#listeners.get(event) ?? []), { call, once: true }])
    return this
  }
  off(event: string, call: Listener): this {
    const all = this.#listeners.get(event) ?? [], at = all.findIndex((l) => l.call === call)
    this.#listeners.set(event, all.filter((_, i) => i !== at))
    return this
  }
  addListener(event: string, call: Listener): this { return this.on(event, call) }
  removeListener(event: string, call: Listener): this { return this.off(event, call) }
  removeAllListeners(event?: string): this {
    if (event === undefined) this.#listeners.clear()
    else this.#listeners.delete(event)
    return this
  }
  listenerCount(event: string): number { return this.#listeners.get(event)?.length ?? 0 }
  emit(event: string, ...args: unknown[]): boolean {
    const all = this.#listeners.get(event) ?? []
    if (!all.length && event === 'error') console.error(args[0])
    for (const l of all) {
      if (l.once) this.off(event, l.call)
      ;(l.call as (...a: unknown[]) => void)(...args)
    }
    return all.length > 0
  }
}
export function once(from: EventEmitter, event: string): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const failed = (e: Error) => {
      from.off(event, done)
      reject(e)
    }
    const done = (...args: never[]) => {
      from.off('error', failed as Listener)
      resolve(args)
    }
    from.once(event, done)
    if (event !== 'error') from.once('error', failed as Listener)
  })
}
export default EventEmitter
