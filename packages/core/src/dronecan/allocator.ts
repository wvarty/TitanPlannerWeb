/**
 * Gives a node id to one that asks without having any. TP DroneCAN.cs SetupDynamicNodeAllocator.
 * https://dronecan.github.io/Specification/6._Application_level_functions/#dynamic-node-id-allocation
 */
import type { Allocation } from './messages.ts'

const hex = (b: readonly number[]) => b.map((x) => x.toString(16).padStart(2, '0')).join('')

export class Allocator {
  #taken: (id: number) => boolean
  #ids = new Map<string, number>()
  #unique: number[] = []

  constructor(taken: (id: number) => boolean) {
    this.#taken = taken
  }
  /** A node that has an id, with its unique one: 32 hex digits. */
  known(id: number, unique: string): void {
    for (const [u, i] of this.#ids) if (i === id) this.#ids.delete(u)
    this.#ids.set(unique, id)
  }
  /** The unique id comes in three parts, each answered with what there is of it so far, the last with the node's id. */
  request(a: Allocation): Allocation | undefined {
    const part = [...a.unique_id]
    if (a.first_part_of_unique_id) this.#unique = part
    else if (this.#unique.length > 0 && this.#unique.length + part.length <= 16) this.#unique = [...this.#unique, ...part]
    else {
      this.#unique = []
      return undefined
    }
    const unique = this.#unique
    if (unique.length < 16) return { node_id: 0, first_part_of_unique_id: false, unique_id: Uint8Array.from(unique) }
    this.#unique = []
    const id = this.#idFor(hex(unique), a.node_id)
    return id === undefined ? undefined : { node_id: id, first_part_of_unique_id: false, unique_id: Uint8Array.from(unique) }
  }
  #idFor(unique: string, wanted: number): number | undefined {
    const before = this.#ids.get(unique)
    if (before !== undefined) return before
    const given = new Set(this.#ids.values())
    const free = (id: number) => id >= 1 && id <= 125 && !given.has(id) && !this.#taken(id)
    let id = wanted
    if (!free(id)) for (id = 125; id >= 1 && !free(id);) id--
    if (id < 1) return undefined
    this.#ids.set(unique, id)
    return id
  }
}
