/** The pictures of a stack of tile mosaics: layers.ts says which tiles they hold. sitl_video.py Clipmap. */
import { filter, sharpen, type GL } from './gl.ts'
import { Layers, TILE, type Fetched, type Stack, type TileData, type TileKey, type Tiles } from './layers.ts'

/** in the mosaic of heights: nothing there (yet) */
const NO_HEIGHT = -1e6
const MIPMAPS = 5
/** The pictures' smaller copies are made anew at most so often, ms. */
const FINISH_MS = 150

interface Mosaic { texture: WebGLTexture; format: number; type: number; tile: number }

export class Clipmap {
  readonly layers: Layers
  readonly #gl: GL
  readonly #mosaics: Mosaic[]
  /** 255 where a slot holds its tile, for each level */
  readonly #mask: Uint8Array
  readonly #blank: readonly ArrayBufferView[]
  #stale = true
  #finished = -Infinity

  /**
   * Imagery is kept as the JPEGs hold it, brightness at full size and color at half: a third of the memory of RGBA, which
   * matters as this is the bulk of what the camera takes.
   */
  constructor(gl: GL, stack: Stack, tiles: Tiles) {
    this.#gl = gl
    this.layers = new Layers(stack, tiles, (level, x, y, data) => this.#put(level, x, y, data))
    this.#mask = new Uint8Array(stack.levels * stack.n * stack.n)
    if (stack.kind === 'image') {
      this.#mosaics = [this.#mosaic(gl.R8, gl.RED, gl.UNSIGNED_BYTE, TILE, true), this.#mosaic(gl.RG8, gl.RG, gl.UNSIGNED_BYTE, TILE / 2, true), this.#mosaic(gl.R8, gl.RED, gl.UNSIGNED_BYTE, 1, false)]
      this.#blank = [new Uint8Array(TILE * TILE), new Uint8Array(TILE * TILE / 2).fill(128)]
    } else {
      this.#mosaics = [this.#mosaic(gl.R32F, gl.RED, gl.FLOAT, TILE, false)]
      this.#blank = [new Float32Array(TILE * TILE).fill(NO_HEIGHT)]
    }
  }
  /** Its pictures: brightness, color and the mask; or the heights. */
  get textures(): WebGLTexture[] { return this.#mosaics.map((m) => m.texture) }

  #mosaic(internal: number, format: number, type: number, tile: number, mipmaps: boolean): Mosaic {
    const gl = this.#gl, { n, levels } = this.layers.stack, texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture)
    // every slot is blanked by the first update, as no tile is in it yet
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, mipmaps ? MIPMAPS : 1, internal, n * tile, n * tile, levels)
    filter(gl, gl.TEXTURE_2D_ARRAY, { mipmaps, repeat: true })
    if (mipmaps) sharpen(gl, gl.TEXTURE_2D_ARRAY, 16)
    return { texture, format, type, tile }
  }
  #put(level: number, x: number, y: number, data: TileData | null): void {
    const gl = this.#gl, { n, kind } = this.layers.stack
    const pictures = data === null ? this.#blank : 'heights' in data ? [data.heights] : [data.luma, data.chroma]
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    pictures.forEach((picture, i) => {
      const { texture, format, type, tile } = this.#mosaics[i]!
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture)
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x * tile, y * tile, level, tile, tile, 1, format, type, picture)
    })
    if (kind === 'image') this.#mask[(level * n + y) * n + x] = data ? 255 : 0
    this.#stale = true
  }
  receive(key: TileKey, data: Fetched): void { this.layers.receive(key, data, performance.now()) }
  /** After a batch of tiles: the mask and the smaller copies are brought up to date, a few times a second at most. */
  finish(): void {
    const gl = this.#gl, { n, kind, levels } = this.layers.stack, now = performance.now()
    if (!this.#stale || kind !== 'image' || now - this.#finished < FINISH_MS) return
    const [luma, chroma, have] = this.#mosaics
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, have!.texture)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, n, n, levels, gl.RED, gl.UNSIGNED_BYTE, this.#mask)
    for (const m of [luma!, chroma!]) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, m.texture)
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY)
    }
    this.#stale = false
    this.#finished = now
  }
  release(): void { for (const m of this.#mosaics) this.#gl.deleteTexture(m.texture) }
}
