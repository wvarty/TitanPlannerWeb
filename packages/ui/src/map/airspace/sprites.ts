/** The aircraft's pictures by category, in a color. TP GMapMarkerADSBPlane. */
/** a picture's side, in the 2D map's pixels */
export const SIZE = 72
const files = import.meta.glob<string>('./sprites/*.png', { eager: true, query: '?url', import: 'default' })
const pictures = new Map<string, HTMLImageElement>()
const colored = new Map<string, HTMLCanvasElement>()

/** A sprite with its white parts in a color; undefined until it has loaded. TP GMapMarkerADSBPlane.ColorSprite. */
export function spritePicture(name: string, color: string): HTMLCanvasElement | undefined {
  const key = `${name} ${color}`
  const done = colored.get(key)
  if (done) return done
  let image = pictures.get(name)
  if (!image) {
    image = new Image()
    image.src = files[`./sprites/${name}.png`]!
    pictures.set(name, image)
  }
  if (!image.complete || !image.naturalWidth) return undefined
  const layer = (draw: (c: CanvasRenderingContext2D) => void) => {
    const el = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE })
    draw(el.getContext('2d', { willReadFrequently: true })!)
    return el
  }
  const fill = layer((c) => {
    c.fillStyle = color
    c.fillRect(0, 0, SIZE, SIZE)
  }).getContext('2d')!.getImageData(0, 0, 1, 1).data
  const el = layer((c) => {
    c.drawImage(image, 0, 0, SIZE, SIZE)
    const data = c.getImageData(0, 0, SIZE, SIZE)
    for (let i = 0; i < data.data.length; i += 4) if (data.data[i + 3] && data.data[i] === 255 && data.data[i + 1] === 255 && data.data[i + 2] === 255) data.data.set(fill, i)
    c.putImageData(data, 0, 0)
  })
  colored.set(key, el)
  return el
}


export interface Solid { position: Float32Array; normal: Float32Array; uv: Float32Array; index: Uint16Array }
const solids = new Map<string, Solid>()
/** a solid's corners are this many of the picture's pixels apart; it is rounded over this many from its edge, to this height */
const STEP = 2, ROUND = 7, RISE = 6
/**
 * A picture as a low solid, for the map's own picture: its outline blown up like a cushion, rounded at its edges, flatter
 * below than on top, with the picture itself on it, which cuts its outline. From above it is the picture; from the side it has
 * a body. Two long and wide, its nose to the north; undefined until the picture has loaded. By the maintainer.
 */
export function spriteSolid(name: string): Solid | undefined {
  const done = solids.get(name)
  if (done) return done
  let image = pictures.get(name)
  if (!image) {
    image = new Image()
    image.src = files[`./sprites/${name}.png`]!
    pictures.set(name, image)
  }
  if (!image.complete || !image.naturalWidth) return undefined
  const pen = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }).getContext('2d', { willReadFrequently: true })!
  pen.drawImage(image, 0, 0, SIZE, SIZE)
  const { data } = pen.getImageData(0, 0, SIZE, SIZE)
  // how far each pixel of it is from its edge, in pixels: over it there and back
  const far = new Float32Array(SIZE * SIZE)
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= SIZE || y >= SIZE ? 0 : far[y * SIZE + x]!)
  for (let i = 0; i < far.length; i++) far[i] = data[i * 4 + 3]! > 127 ? 1e3 : 0
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (far[y * SIZE + x]!) far[y * SIZE + x] = Math.min(far[y * SIZE + x]!, at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414)
  for (let y = SIZE - 1; y >= 0; y--) for (let x = SIZE - 1; x >= 0; x--) if (far[y * SIZE + x]!) far[y * SIZE + x] = Math.min(far[y * SIZE + x]!, at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414)
  const n = SIZE / STEP, across = n + 1, half = SIZE / 2
  const high = (i: number, j: number) => RISE * Math.sin((Math.PI / 2) * Math.min(1, at(Math.min(SIZE - 1, i * STEP), Math.min(SIZE - 1, j * STEP)) / ROUND))
  const position = new Float32Array(across * across * 6), normal = new Float32Array(across * across * 6), uv = new Float32Array(across * across * 4)
  for (let j = 0; j < across; j++) for (let i = 0; i < across; i++) {
    const k = j * across + i, h = high(i, j)
    // the slope there, east and north
    const east = (high(Math.min(n, i + 1), j) - high(Math.max(0, i - 1), j)) / (2 * STEP), north = -(high(i, Math.min(n, j + 1)) - high(i, Math.max(0, j - 1))) / (2 * STEP)
    const x = (i * STEP - half) / half, y = (half - j * STEP) / half
    for (const [side, by] of [[0, 1], [1, -0.6]] as const) {
      const o = (k + side * across * across) * 3, long = Math.hypot(east * by, north * by, 1)
      position.set([x, y, (h * by) / half], o)
      normal.set([(-east * Math.abs(by)) / long, (-north * Math.abs(by)) / long, Math.sign(by) / long], o)
      uv.set([(i * STEP) / SIZE, 1 - (j * STEP) / SIZE], (k + side * across * across) * 2)
    }
  }
  const index: number[] = []
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    // only where some of the picture is
    let some = false
    for (let y = j * STEP; y <= Math.min(SIZE - 1, (j + 1) * STEP) && !some; y++) for (let x = i * STEP; x <= Math.min(SIZE - 1, (i + 1) * STEP); x++) if (at(x, y) > 0) some = true
    if (!some) continue
    const a = j * across + i, b = a + 1, c = a + across, d = c + 1
    for (const o of [0, across * across]) index.push(a + o, c + o, b + o, b + o, c + o, d + o)
  }
  const solid = { position, normal, uv, index: Uint16Array.from(index) }
  solids.set(name, solid)
  return solid
}
