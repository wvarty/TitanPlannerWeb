/** A typed event with no platform behind it. */
export interface Event<T> {
  (listener: (value: T) => void): () => void
}
export class Emitter<T> {
  #listeners = new Set<(value: T) => void>()
  readonly event: Event<T> = (listener) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }
  emit(value: T): void {
    for (const l of [...this.#listeners]) l(value)
  }
  get size(): number {
    return this.#listeners.size
  }
}
