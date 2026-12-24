/** One texture with every picture of the scene: TP's waypoint markers, the rally points' and the POIs', the dot in them, the ring of a vehicle, and the characters of labels. */
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace } from 'three'
import { poiInk } from '@tpn/core/poi/poi.ts'
import { token } from '../../theme/tokens.ts'
import wp from '../assets/wp_3d.png?url'
import wpAlt from '../assets/wp_3d_alt.png?url'

const SIZE = 1024
const CELL = 256
const GLYPH = { width: 84, height: 128, top: CELL + 16 }
/** under the characters: the rally point's picture, then a POI's for each color of them */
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
  readonly #pictures: { image: HTMLImageElement; x: number }[] = []
  #ring: string

  constructor(ring: string, onChange: () => void) {
    const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE })
    const c = (this.#ctx = canvas.getContext('2d')!)
    this.texture = Object.assign(new CanvasTexture(canvas), {
      flipY: false, premultiplyAlpha: true, colorSpace: NoColorSpace, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 4,
    })
    this.#ring = ring
    this.paint()
    for (const [src, x] of [[wp, 0], [wpAlt, CELL]] as const) {
      const image = new Image()
      image.onload = () => {
        this.#pictures.push({ image, x })
        c.drawImage(image, x, 0, CELL, CELL)
        this.texture.needsUpdate = true
        onChange()
      }
      image.src = src
    }
  }
  /** Everything in it, in the theme's colors. */
  paint(): void {
    const c = this.#ctx, casing = token('map.casing'), label = token('map.label'), shadow = token('map.shadow')
    this.#pins.clear()
    c.save()
    c.clearRect(0, 0, SIZE, SIZE)
    for (const { image, x } of this.#pictures) c.drawImage(image, x, 0, CELL, CELL)
    c.fillStyle = token('map.dot3d')
    c.beginPath()
    c.arc(3 * CELL + 64, 64, 60, 0, 2 * Math.PI)
    c.fill()
    // TP LabelTextures.cs: Arial Bold of 48 in a texture 128 high, with a black outline; twice as fine here
    Object.assign(c, { font: 'bold 96px Arial, Helvetica, sans-serif', textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: 12 })
    ;[...CHARACTERS].forEach((ch, i) => {
      const [x, y] = [(i % 12) * GLYPH.width + GLYPH.width / 2, GLYPH.top + Math.floor(i / 12) * GLYPH.height + GLYPH.height / 2 + 6]
      c.strokeStyle = casing
      c.strokeText(ch, x, y)
      c.fillStyle = label
      c.fillText(ch, x, y)
      this.#widths.set(ch, c.measureText(ch).width)
    })
    // The 2D map's rally point, as TP's 3D map has it (GMapMarkerRallyPt.Draw): 30 across, a shadow of 13 round a purple disc of
    // 11 with a white outline 2 wide, and a white R centered by its own shape
    {
      const unit = PIN / 30, middle = { x: PIN / 2, y: PINS_TOP + PIN / 2 }
      const disc = (radius: number) => {
        c.beginPath()
        c.arc(middle.x, middle.y, radius * unit, 0, 2 * Math.PI)
      }
      c.save()
      disc(13)
      c.fillStyle = shadow
      c.fill()
      disc(11)
      Object.assign(c, { fillStyle: token('map.rally.background'), strokeStyle: token('map.rally.border'), lineWidth: 2 * unit })
      c.fill()
      c.stroke()
      Object.assign(c, { font: `bold ${11 * unit}px "Segoe UI", "Open Sans", Arial, sans-serif`, textAlign: 'left', textBaseline: 'alphabetic', fillStyle: token('map.rally.text') })
      const m = c.measureText('R')
      c.fillText('R', middle.x - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, middle.y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
      c.restore()
    }
    c.restore()
    this.ring = this.#ring
  }
  /** The ring's color. TP VehicleMarkerOverlay.RingTexture: 54 of 60 out, 4 wide. */
  set ring(color: string) {
    this.#ring = color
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
  /**
   * The 2D map's POI in a color, as TP's 3D map has it (GMapMarkerPOI.Draw): 28 across, a shadow of 12 round a disc of 10 in
   * the color, with an outline 2 wide and a dot of 3.8 in the middle that stand out from it. Past as many colors as there is
   * room for, the last one's.
   */
  poi(color: string): Area {
    const have = this.#pins.get(color)
    if (have) return have
    const n = Math.min(this.#pins.size + 1, PINS - 1), c = this.#ctx
    const [x, y] = [(n % 8) * PIN, PINS_TOP + Math.floor(n / 8) * PIN]
    const at = area(x, y, PIN, PIN)
    if (this.#pins.size + 1 >= PINS) return at
    const unit = PIN / 28, ink = poiInk(color)
    const disc = (radius: number) => {
      c.beginPath()
      c.arc(x + PIN / 2, y + PIN / 2, radius * unit, 0, 2 * Math.PI)
    }
    c.save()
    disc(12)
    c.fillStyle = token('map.shadow')
    c.fill()
    disc(10)
    Object.assign(c, { fillStyle: color, strokeStyle: ink, lineWidth: 2 * unit })
    c.fill()
    c.stroke()
    disc(3.8)
    c.fillStyle = ink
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
