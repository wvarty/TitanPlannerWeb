/** The pictures of /hud.jpg, /map.jpg and /both.jpg, made only while somebody looks. TP httpserver.cs, GCSViews/FlightData.cs. */
import { useEffect } from 'react'
import type { Map as GlMap } from 'maplibre-gl'
import type { WebImage } from '@tgcs/core/api/outputs.ts'
import { useMap } from '../../map/MapView.tsx'
import { link } from '../../stores/index.ts'
import { hudPictures } from '../../video/recording.ts'

const EVERY = 200
let shown: GlMap | undefined
/** The FLY map, in which it stands, is the one of the pictures. */
export function MapPictures(): null {
  const map = useMap()
  useEffect(() => {
    shown = map
    return () => { if (shown === map) shown = undefined }
  }, [map])
  return null
}
const jpegOf = async (canvas: HTMLCanvasElement): Promise<Uint8Array<ArrayBuffer> | null> => {
  const blob = await new Promise<Blob | null>((r) => { canvas.toBlob(r, 'image/jpeg', 0.8) })
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null
}
/** What the map and the canvases on it show; null while no map is. */
async function drawMap(): Promise<HTMLCanvasElement | null> {
  const map = shown
  if (!map) return null
  const box = map.getContainer(), { clientWidth: width, clientHeight: height } = box
  if (!width || !height) return null
  const canvas = Object.assign(document.createElement('canvas'), { width, height }), g = canvas.getContext('2d')!
  // WebGL's picture is there only in the frame that drew it
  await new Promise<void>((done) => {
    const late = setTimeout(done, 1000)
    map.once('render', () => {
      const at = box.getBoundingClientRect()
      for (const c of box.querySelectorAll('canvas')) {
        const r = c.getBoundingClientRect()
        if (c.width && c.height && r.width) g.drawImage(c, r.x - at.x, r.y - at.y, r.width, r.height)
      }
      clearTimeout(late)
      done()
    })
    map.triggerRepaint()
  })
  return canvas
}
/** The HUD, and the map to its right, as TP has them. */
async function both(hud: Uint8Array | null, map: HTMLCanvasElement | null): Promise<Uint8Array | null> {
  if (!hud || !map) return hud ?? (map && jpegOf(map))
  const left = await createImageBitmap(new Blob([new Uint8Array(hud)], { type: 'image/jpeg' }))
  const canvas = Object.assign(document.createElement('canvas'), { width: left.width + map.width, height: Math.max(left.height, map.height) }), g = canvas.getContext('2d')!
  g.drawImage(left, 0, 0)
  g.drawImage(map, left.width, 0)
  left.close()
  return jpegOf(canvas)
}

let stop: (() => void) | undefined, now = ''
function follow(wanted: readonly WebImage[]): void {
  if (now === (now = wanted.join())) return
  stop?.()
  stop = undefined
  if (!wanted.length) return
  const hud = wanted.some((w) => w !== 'map') ? hudPictures() : undefined
  const grab = async (which: WebImage) => {
    if (which === 'hud') return hud!.grab()
    const map = await drawMap()
    return which === 'both' ? both(await hud!.grab(), map) : map && jpegOf(map)
  }
  const timers = wanted.map((which) => {
    let busy = false
    return setInterval(() => {
      if (busy) return
      busy = true
      grab(which).then((jpeg) => jpeg && link.call('web.image', { which, jpeg: new Uint8Array(jpeg) })).catch((e: unknown) => { console.warn('Picture for the web server', e) }).finally(() => { busy = false })
    }, EVERY)
  })
  stop = () => {
    timers.forEach(clearInterval)
    hud?.close()
  }
}
/** Answers the web server's wish for pictures; from the main window. */
export function startWebImages(): void {
  let heard: ReturnType<typeof setTimeout> | undefined
  link.on('webImages', ({ wanted }) => {
    clearTimeout(heard)
    // it says so every two seconds while they are wanted
    if (wanted.length) heard = setTimeout(() => follow([]), 7000)
    follow(wanted)
  })
}
