/** Where the 3D map's pictures, heights and models come from: the shared map tiles and the services, through workers. */
import { BufferAttribute, BufferGeometry } from 'three'
import { gridArea, loadTile, type Heights } from '@tgcs/core/map3d/load.ts'
import type { TileResult } from '@tgcs/core/map3d/loader.ts'
import type { TileMesh } from '@tgcs/core/map3d/mesh.ts'
import type { ModelName } from '@tgcs/core/map3d/model.ts'
import type { TileRequest } from '@tgcs/core/map3d/quadtree.ts'
import type { TileId } from '@tgcs/core/map3d/tiles.ts'
import { readSetting, services } from '../stores/index.ts'
import type { Answer, Job } from './tile.worker.ts'

const files = import.meta.glob<string>('./assets/*.bin', { eager: true, query: '?url', import: 'default' })
export const modelUrl = (name: ModelName): string => files[`./assets/${name}.bin`]!

class Workers {
  readonly #workers: Worker[]
  readonly #waiting = new Map<number, { done(v: unknown): void; fail(e: Error): void }>()
  #next = 0

  constructor(count: number) {
    this.#workers = Array.from({ length: count }, () => {
      const w = new Worker(new URL('./tile.worker.ts', import.meta.url), { type: 'module', name: '3D map' })
      w.onmessage = ({ data }: MessageEvent<Answer>) => {
        const asked = this.#waiting.get(data.id)
        this.#waiting.delete(data.id)
        if (data.error === undefined) asked?.done(data.value)
        else asked?.fail(new Error(data.error))
      }
      w.onerror = (e) => {
        for (const a of this.#waiting.values()) a.fail(new Error(e.message || 'The 3D map\'s worker failed'))
        this.#waiting.clear()
      }
      return w
    })
  }
  run<T>(job: Job, transfer: Transferable[] = []): Promise<T> {
    const id = this.#next++
    return new Promise<T>((done, fail) => {
      this.#waiting.set(id, { done: done as (v: unknown) => void, fail })
      this.#workers[id % this.#workers.length]!.postMessage({ ...job, id }, transfer)
    })
  }
  stop(): void {
    for (const w of this.#workers) w.terminate()
    for (const a of this.#waiting.values()) a.fail(new Error('Stopped'))
    this.#waiting.clear()
  }
}

/** nothing is asked of the internet: what isn't there is not cached, which may change */
const cachedOnly = (): boolean => readSetting('offline', false) || readSetting('mapCache', 'ServerAndCache') === 'CacheOnly'

export class MapSources {
  readonly #workers = new Workers(Math.max(1, Math.min(4, Math.floor(navigator.hardwareConcurrency / 2))))
  /** the tile ids of the map in use, bottom first */
  layers: string[] = []
  /** the last failure to get heights, for Stats For Nerds */
  elevationError = ''

  load = (r: TileRequest, signal: AbortSignal): Promise<TileResult<ImageBitmap>> => loadTile(r, {
    picture: async (tile) => {
      const image = await this.#workers.run<ImageBitmap | null>({ kind: 'picture', tile, layers: this.layers })
      return image ? { image } : cachedOnly() ? 'offline' : 'noData'
    },
    heights: this.heights,
    mesh: (request, heights) => this.#workers.run<TileMesh>({ kind: 'mesh', request, heights }, [heights.buffer as ArrayBuffer]),
  }, signal)

  /** Without its heights a tile is still worth showing, so a failure counts as heights to come. */
  heights = async (id: TileId, n: number): Promise<Heights> => {
    try {
      const { heights, loading } = await services.call('elevation.grid', { area: gridArea(id, n), columns: n + 1, rows: n + 1 })
      this.elevationError = ''
      return { heights, loading }
    } catch (e) {
      this.elevationError = e instanceof Error ? e.message : String(e)
      return { heights: new Float32Array((n + 1) ** 2).fill(NaN), loading: true }
    }
  }
  async model(from: { url: string } | { data: Uint8Array }): Promise<BufferGeometry> {
    const { points, normals } = await this.#workers.run<{ points: Float32Array; normals: Float32Array }>('url' in from ? { kind: 'model', url: new URL(from.url, location.href).href } : { kind: 'stl', data: from.data })
    return new BufferGeometry().setAttribute('position', new BufferAttribute(points, 3)).setAttribute('normal', new BufferAttribute(normals, 3))
  }
  stop(): void {
    this.#workers.stop()
  }
}
