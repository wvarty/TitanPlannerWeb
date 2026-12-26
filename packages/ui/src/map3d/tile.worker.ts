/** Fetches and decodes a tile's picture, and builds its mesh, away from the interface. */
import { tileUrl } from '../stores/browser.ts'
import { meshOf } from '@tgcs/core/map3d/load.ts'
import { flatNormals, parseStl, unpackModel } from '@tgcs/core/map3d/model.ts'
import type { TileRequest } from '@tgcs/core/map3d/quadtree.ts'
import type { TileId } from '@tgcs/core/map3d/tiles.ts'

export type Job =
  | { kind: 'picture'; tile: TileId; /** the maps drawn over each other, bottom first */ layers: string[] }
  | { kind: 'mesh'; request: TileRequest; heights: Float32Array }
  | { kind: 'model'; url: string }
  | { kind: 'stl'; data: Uint8Array }
export type Asked = Job & { id: number }
export interface Answer { id: number; value?: unknown; error?: string }

const options: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }
async function layer(id: string, t: TileId): Promise<ImageBitmap | null> {
  const r = await fetch(tileUrl(id, t.z, t.x, t.y))
  if (r.status === 404) return null
  if (!r.ok) throw new Error((await r.text().catch(() => '')) || `The map answered ${r.status}`)
  return createImageBitmap(await r.blob(), options)
}
/** Null when the bottom layer has no such tile; the others, labels and roads, may have none. */
async function picture(t: TileId, layers: string[]): Promise<ImageBitmap | null> {
  const [base, ...over] = await Promise.all(layers.map((id, i) => (i ? layer(id, t).catch(() => null) : layer(id, t))))
  if (!base) return null
  const top = over.filter((b) => b !== null)
  if (!top.length) return base
  const canvas = new OffscreenCanvas(base.width, base.height)
  const c = canvas.getContext('2d')!
  for (const b of [base, ...top]) {
    c.drawImage(b, 0, 0, canvas.width, canvas.height)
    b.close()
  }
  return canvas.transferToImageBitmap()
}

self.onmessage = ({ data }: MessageEvent<Asked>) => {
  void run(data).then(
    ([value, ...transfer]) => self.postMessage({ id: data.id, value } satisfies Answer, { transfer: transfer as Transferable[] }),
    (e: unknown) => self.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) } satisfies Answer),
  )
}
async function run(job: Job): Promise<[unknown, ...Transferable[]]> {
  switch (job.kind) {
    case 'picture': {
      const image = await picture(job.tile, job.layers)
      return image ? [image, image] : [null]
    }
    case 'mesh': {
      const mesh = meshOf(job.request, job.heights)
      const buffers = new Set([mesh.vertices.buffer, mesh.heights.buffer])
      return [mesh, ...(buffers as Set<ArrayBuffer>)]
    }
    default: {
      const points = job.kind === 'stl' ? parseStl(job.data) : unpackModel(await (await fetch(job.url)).arrayBuffer())
      const normals = flatNormals(points)
      return [{ points, normals }, points.buffer as ArrayBuffer, normals.buffer as ArrayBuffer]
    }
  }
}
