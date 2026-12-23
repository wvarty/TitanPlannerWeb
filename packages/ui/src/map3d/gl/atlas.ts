/** One texture with every picture of the scene: TP's waypoint markers, the rally points' and the POIs', the dot in them, the ring of a vehicle, and the characters of labels. */
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace } from 'three'
import wp from '../assets/wp_3d.png?url'
import wpAlt from '../assets/wp_3d_alt.png?url'

const SIZE = 1024
const CELL = 256
const GLYPH = { width: 84, height: 128, top: CELL + 16 }
/** under the characters: the rally point's, then a pin for each color of the POIs */
const PIN = 128, PINS_TOP = GLYPH.top + 2 * GLYPH.height, PINS = 8 * 3
const CHARACTERS = '0123456789HRG'
/** u, v from the top left, of the picture's left, top, right and bottom */
export type Area = readonly [number, number, number, number]
const area = (x: number, y: number, w: number, h: number): Area => [x / SIZE, y / SIZE, (x + w) / SIZE, (y + h) / SIZE]
export const areas = { waypoint: area(0, 0, CELL, CELL), special: area(CELL, 0, CELL, CELL), ring: area(2 * CELL, 0, CELL, CELL), dot: area(3 * CELL, 0, CELL / 2, CELL / 2), rally: area(0, PINS_TOP, PIN, PIN) }

/** A label's characters: their place in the texture, and left and right in halves of the label's height. */
export interface Glyph { area: Area; left: number; right: number }
export class Atlas {
  readonly texture: CanvasTexture
  readonly #ctx: CanvasRenderingContext2D
  readonly #widths = new Map<string, number>()
  readonly #pins = new Map<string, Area>()

  constructor(ring: string, onChange: () => void) {
    const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE })
    const c = (this.#ctx = canvas.getContext('2d')!)
    this.texture = Object.assign(new CanvasTexture(canvas), {
      flipY: false, premultiplyAlpha: true, colorSpace: NoColorSpace, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 4,
    })
    c.fillStyle = '#FF0'
    c.beginPath()
    c.arc(3 * CELL + 64, 64, 60, 0, 2 * Math.PI)
    c.fill()
    // TP LabelTextures.cs: Arial Bold of 48 in a texture 128 high, with a black outline; twice as fine here
    Object.assign(c, { font: 'bold 96px Arial, Helvetica, sans-serif', textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: 12 })
    ;[...CHARACTERS].forEach((ch, i) => {
      const [x, y] = [(i % 12) * GLYPH.width + GLYPH.width / 2, GLYPH.top + Math.floor(i / 12) * GLYPH.height + GLYPH.height / 2 + 6]
      c.strokeStyle = '#000'
      c.strokeText(ch, x, y)
      c.fillStyle = '#FFF'
      c.fillText(ch, x, y)
      this.#widths.set(ch, c.measureText(ch).width)
    })
    // the 2D map's: a black hexagon, its number put over it
    c.beginPath()
    for (const [x, y] of [[64, 6], [116, 35], [116, 93], [64, 122], [12, 93], [12, 35]] as const) c.lineTo(x, PINS_TOP + y)
    c.closePath()
    Object.assign(c, { fillStyle: '#000', strokeStyle: '#FFF', lineWidth: 6 })
    c.fill()
    c.stroke()
    this.ring = ring
    for (const [src, x] of [[wp, 0], [wpAlt, CELL]] as const) {
      const image = new Image()
      image.onload = () => {
        c.drawImage(image, x, 0, CELL, CELL)
        this.texture.needsUpdate = true
        onChange()
      }
      image.src = src
    }
  }
  /** The ring's color. TP VehicleMarkerOverlay.RingTexture: 54 of 60 out, 4 wide. */
  set ring(color: string) {
    const c = this.#ctx
    const half = CELL / 2
    c.clearRect(2 * CELL, 0, CELL, CELL)
    c.save()
    c.strokeStyle = color
    c.lineWidth = (4 * half) / 60
    c.beginPath()
    c.arc(2 * CELL + half, half, (52 * half) / 60, 0, 2 * Math.PI)
    c.stroke()
    c.restore()
    this.texture.needsUpdate = true
  }
  /** A pin in a color, its tip at the middle of the foot. Past as many as there is room for, the last one's. */
  pin(color: string): Area {
    const have = this.#pins.get(color)
    if (have) return have
    const n = Math.min(this.#pins.size + 1, PINS - 1), c = this.#ctx
    const [x, y] = [(n % 8) * PIN, PINS_TOP + Math.floor(n / 8) * PIN]
    const at = area(x, y, PIN, PIN)
    if (this.#pins.size + 1 >= PINS) return at
    c.save()
    Object.assign(c, { fillStyle: color, strokeStyle: '#FFF', lineWidth: 6 })
    c.beginPath()
    c.arc(x + 64, y + 48, 40, Math.PI * 0.85, Math.PI * 0.15)
    c.lineTo(x + 64, y + 124)
    c.closePath()
    c.fill()
    c.stroke()
    c.fillStyle = '#FFF'
    c.beginPath()
    c.arc(x + 64, y + 48, 14, 0, 2 * Math.PI)
    c.fill()
    c.restore()
    this.#pins.set(color, at)
    this.texture.needsUpdate = true
    return at
  }
  glyphs(text: string): Glyph[] {
    const known = [...text].filter((ch) => this.#widths.has(ch))
    let x = -known.reduce((n, ch) => n + this.#widths.get(ch)!, 0) / 2
    return known.map((ch) => {
      const i = CHARACTERS.indexOf(ch)
      const middle = x + this.#widths.get(ch)! / 2
      x += this.#widths.get(ch)!
      return {
        area: area((i % 12) * GLYPH.width, GLYPH.top + Math.floor(i / 12) * GLYPH.height, GLYPH.width, GLYPH.height),
        left: (middle - GLYPH.width / 2) / GLYPH.height, right: (middle + GLYPH.width / 2) / GLYPH.height,
      }
    })
  }
}
