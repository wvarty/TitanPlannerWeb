/** Lines and pictures that are put together anew each frame, in buffers that grow. */
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBuffer, InterleavedBufferAttribute, Mesh, type Material } from 'three'
import { WALL_FLOATS } from '@tgcs/core/map3d/fence.ts'
import type { Vec3 } from '@tgcs/core/map3d/matrix.ts'
import type { Atlas, Area } from './atlas.ts'

const LINE = 11

export class Lines {
  readonly mesh: Mesh<InstancedBufferGeometry>
  #data = new Float32Array(LINE * 256)
  #count = 0

  constructor(material: Material) {
    this.mesh = new Mesh(new InstancedBufferGeometry(), material)
    this.mesh.frustumCulled = false
    this.#buffers()
  }
  #buffers(): void {
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0]), 3))
    g.setIndex([0, 1, 2, 2, 1, 3])
    const buffer = new InstancedInterleavedBuffer(this.#data, LINE, 1).setUsage(DynamicDrawUsage)
    ;([['from', 3, 0], ['to', 3, 3], ['tint', 4, 6], ['width', 1, 10]] as const).forEach(([name, size, at]) => g.setAttribute(name, new InterleavedBufferAttribute(buffer, size, at)))
    this.mesh.geometry.dispose()
    this.mesh.geometry = g
  }
  begin(): void {
    this.#count = 0
  }
  /** x, y, z of each point of a line; `eye` is where the camera is. Width in pixels of the picture. */
  add(points: readonly number[], eye: Vec3, [r, g, b]: readonly [number, number, number], width: number, alpha = 1): void {
    const n = points.length / 3 - 1
    if (n < 1) return
    if ((this.#count + n) * LINE > this.#data.length) {
      const grown = new Float32Array(Math.max((this.#count + n) * LINE, this.#data.length * 2))
      grown.set(this.#data)
      this.#data = grown
      this.#buffers()
    }
    const d = this.#data
    let o = this.#count * LINE
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 6; k += 3) {
        d[o++] = points[i * 3 + k]! - eye.x
        d[o++] = points[i * 3 + k + 1]! - eye.y
        d[o++] = points[i * 3 + k + 2]! - eye.z
      }
      d[o++] = r
      d[o++] = g
      d[o++] = b
      d[o++] = alpha
      d[o++] = width
    }
    this.#count += n
  }
  end(): void {
    this.mesh.geometry.instanceCount = this.#count
    this.mesh.visible = this.#count > 0
    if (this.#count) ((this.mesh.geometry.getAttribute('from') as InterleavedBufferAttribute).data as InstancedInterleavedBuffer).needsUpdate = true
  }
  dispose(): void {
    this.mesh.geometry.dispose()
  }
}

const VERTEX = 9
/** a picture as it is */
const PLAIN: readonly [number, number, number] = [1, 1, 1]
/** Pictures that stand upright and face the camera, drawn in the order they are added. */
export class Quads {
  readonly mesh: Mesh<BufferGeometry>
  #data = new Float32Array(0)
  #count = 0
  readonly #atlas: Atlas

  constructor(material: Material, atlas: Atlas) {
    this.#atlas = atlas
    this.mesh = new Mesh(new BufferGeometry(), material)
    this.mesh.frustumCulled = false
    this.#grow(64)
  }
  #grow(quads: number): void {
    const data = new Float32Array(quads * 4 * VERTEX)
    data.set(this.#data)
    this.#data = data
    const g = new BufferGeometry()
    const index = new Uint32Array(quads * 6)
    for (let i = 0; i < quads; i++) index.set([0, 1, 2, 2, 1, 3].map((v) => v + i * 4), i * 6)
    g.setIndex(new BufferAttribute(index, 1))
    const buffer = new InterleavedBuffer(data, VERTEX).setUsage(DynamicDrawUsage)
    ;([['position', 3, 0], ['uv', 2, 3], ['opacity', 1, 5], ['tint', 3, 6]] as const).forEach(([name, size, at]) => g.setAttribute(name, new InterleavedBufferAttribute(buffer, size, at)))
    this.mesh.geometry.dispose()
    this.mesh.geometry = g
  }
  begin(): void {
    this.#count = 0
  }
  /** `box`: left, bottom, right, top in meters from `at`, as the camera sees it; `spin` turns it in its plane, in radians. */
  add([u1, v1, u2, v2]: Area, at: Vec3, eye: Vec3, [left, bottom, right, top]: readonly [number, number, number, number], opacity: number, spin = 0, [r, g, b]: readonly [number, number, number] = PLAIN): void {
    if ((this.#count + 1) * 4 * VERTEX > this.#data.length) this.#grow((this.#data.length / 4 / VERTEX) * 2)
    const dx = at.x - eye.x
    const dy = at.y - eye.y
    const l = Math.hypot(dx, dy) || 1
    const cos = Math.cos(spin)
    const sin = Math.sin(spin)
    let o = this.#count++ * 4 * VERTEX
    for (const [h, v, u, w] of [[left, top, u1, v1], [right, top, u2, v1], [left, bottom, u1, v2], [right, bottom, u2, v2]] as const) {
      const across = h * cos - v * sin
      this.#data.set([dx + (dy / l) * across, dy - (dx / l) * across, at.z - eye.z + h * sin + v * cos, u, w, opacity, r, g, b], o)
      o += VERTEX
    }
  }
  /** One square to the camera, however it looks down on it: `right` and `up` are the camera's own, `half` its half size in meters. TP PointsOverlay.cs */
  addFacing(area: Area, at: Vec3, eye: Vec3, right: Vec3, up: Vec3, half: number, opacity: number, tint: readonly [number, number, number] = PLAIN): void {
    this.#facing(area, at, eye, right, up, [-half, -half, half, half], opacity, tint)
  }
  /** As addFacing, for a box that need not be square nor about `at`: left, bottom, right and top in meters. */
  #facing([u1, v1, u2, v2]: Area, at: Vec3, eye: Vec3, right: Vec3, up: Vec3, [left, bottom, rightEdge, top]: readonly [number, number, number, number], opacity: number, [r, g, b]: readonly [number, number, number]): void {
    if ((this.#count + 1) * 4 * VERTEX > this.#data.length) this.#grow((this.#data.length / 4 / VERTEX) * 2)
    let o = this.#count++ * 4 * VERTEX
    for (const [h, v, u, w] of [[left, top, u1, v1], [rightEdge, top, u2, v1], [left, bottom, u1, v2], [rightEdge, bottom, u2, v2]] as const) {
      this.#data.set([at.x - eye.x + right.x * h + up.x * v, at.y - eye.y + right.y * h + up.y * v, at.z - eye.z + right.z * h + up.z * v, u, w, opacity, r, g, b], o)
      o += VERTEX
    }
  }
  /** A marker's own text, on it and facing the camera as it does: `half` is half the height of its characters' cells. */
  textFacing(text: string, at: Vec3, eye: Vec3, right: Vec3, up: Vec3, half: number, opacity: number, tint: readonly [number, number, number]): void {
    for (const g of this.#atlas.glyphs(text, true)) this.#facing(g.area, at, eye, right, up, [g.left * half * 2, -half, g.right * half * 2, half], opacity, tint)
  }
  /** `half`: half the label's height as TP has it, the text being 48 of its 128. `up`: its middle above `at`. */
  text(text: string, at: Vec3, eye: Vec3, half: number, up: number, opacity: number): void {
    // the glyphs are twice as fine, so their cell is half as high
    for (const g of this.#atlas.glyphs(text)) this.add(g.area, at, eye, [g.left * half, up - half / 2, g.right * half, up + half / 2], opacity)
  }
  end(): void {
    this.mesh.geometry.setDrawRange(0, this.#count * 6)
    this.mesh.visible = this.#count > 0
    if (this.#count) (this.mesh.geometry.getAttribute('position') as InterleavedBufferAttribute).data.needsUpdate = true
  }
  dispose(): void {
    this.mesh.geometry.dispose()
  }
}

/** Triangles of WALL_FLOATS a corner, about a point near them. */
export class Walls {
  readonly mesh: Mesh<BufferGeometry>
  #origin: Vec3 = { x: 0, y: 0, z: 0 }
  constructor(material: Material) {
    this.mesh = new Mesh(new BufferGeometry(), material)
    this.mesh.visible = false
  }
  set(vertices: Float32Array, origin: Vec3): void {
    this.#origin = origin
    this.mesh.geometry.dispose()
    this.mesh.geometry = new BufferGeometry()
    this.mesh.visible = vertices.length > 0
    if (!this.mesh.visible) return
    const buffer = new InterleavedBuffer(vertices, WALL_FLOATS)
    this.mesh.geometry.setAttribute('position', new InterleavedBufferAttribute(buffer, 3, 0))
    this.mesh.geometry.setAttribute('tint', new InterleavedBufferAttribute(buffer, 4, 3))
  }
  place(eye: Vec3): void {
    this.mesh.matrixWorld.makeTranslation(this.#origin.x - eye.x, this.#origin.y - eye.y, this.#origin.z - eye.z)
  }
  dispose(): void {
    this.mesh.geometry.dispose()
  }
}
