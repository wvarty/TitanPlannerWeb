/**
 * Loads terrain tiles, so many at a time, always the best of those wanted now: the wanted set is replaced every frame, and
 * what is no longer in it is dropped before it starts. TP Terrain/TileLoader.cs, whose threads are promises here: the work
 * is done in a worker and the services process.
 */
import { tileKey, type TileId } from './tiles.ts'
import type { TileMesh } from './mesh.ts'
import type { TileRequest } from './quadtree.ts'

export type LoadOutcome = 'loaded' | 'noData' | 'offline' | 'failed' | 'stillPending'
export interface TileResult<I> {
  id: TileId
  kind: TileRequest['kind']
  zoneVersion: number
  outcome: LoadOutcome
  /** none for a remesh */
  image?: I | undefined
  mesh?: TileMesh | undefined
  heightsAreFallback?: boolean
  error?: string
  /** the imagery's time, and the elevation's and the mesh's, in ms */
  fetchMs?: number
  buildMs?: number
}
/** They wait for the imagery servers for the most part. TP has 14 threads. */
export const LOADS = 14

export class TileLoader<I> {
  readonly #load: (r: TileRequest, signal: AbortSignal) => Promise<TileResult<I>>
  readonly #drop: (r: TileResult<I>) => void
  readonly #limit: number
  readonly #stop = new AbortController()
  /** best first */
  #pending: TileRequest[] = []
  readonly #inFlight = new Set<number>()
  readonly #results: TileResult<I>[] = []
  /** finished and not collected: not asked for again meanwhile */
  readonly #done = new Set<number>()

  /** `drop`: frees a result nobody will collect */
  constructor(load: (r: TileRequest, signal: AbortSignal) => Promise<TileResult<I>>, o: { limit?: number; drop?: (r: TileResult<I>) => void } = {}) {
    this.#load = load
    this.#limit = o.limit ?? LOADS
    this.#drop = o.drop ?? (() => undefined)
  }
  get pending(): number {
    return this.#pending.length
  }
  get inFlight(): number {
    return this.#inFlight.size
  }
  get limit(): number {
    return this.#limit
  }
  get hasResults(): boolean {
    return this.#results.length > 0
  }
  get busy(): boolean {
    return this.#pending.length + this.#inFlight.size + this.#results.length > 0
  }

  setRequests(requests: readonly TileRequest[]): void {
    if (this.#stop.signal.aborted) return
    this.#pending = requests.filter(({ id }) => !this.#inFlight.has(tileKey(id)) && !this.#done.has(tileKey(id))).sort((a, b) => a.priority - b.priority)
    this.#next()
  }
  take(): TileResult<I> | undefined {
    const r = this.#results.shift()
    if (r) this.#done.delete(tileKey(r.id))
    return r
  }

  #next(): void {
    while (this.#inFlight.size < this.#limit && this.#pending.length > 0) {
      const job = this.#pending.shift()!
      const key = tileKey(job.id)
      this.#inFlight.add(key)
      this.#load(job, this.#stop.signal).catch((e: unknown): TileResult<I> => ({
        id: job.id, kind: job.kind, zoneVersion: job.zoneVersion, outcome: 'failed', error: e instanceof Error ? e.message : String(e),
      })).then((r) => {
        this.#inFlight.delete(key)
        // nobody collects what finishes after the end
        if (this.#stop.signal.aborted) return this.#drop(r)
        this.#done.add(key)
        this.#results.push(r)
        this.#next()
      })
    }
  }

  dispose(): void {
    this.#stop.abort()
    this.#pending = []
    this.#results.splice(0).forEach(this.#drop)
    this.#done.clear()
  }
}
