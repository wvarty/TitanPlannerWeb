import { useEffect, useRef, useState } from 'react'
import { captionOf } from '@tgcs/core/osd/captions.ts'
import { DJI, NTSC_ROWS, onScreen, type Grid, type OsdItem } from '@tgcs/core/osd/config.ts'
import { token, useTokens } from '../../../theme/tokens.ts'
import font from './clarity.png?url'

/** The font's characters: 16 by 16 of 12 by 18 with a line between. TP OSDConfigurator clarity.png. */
const W = 12, H = 18
let sheet: Promise<HTMLCanvasElement> | undefined
const loadFont = () => (sheet ??= (async () => {
  const image = new Image()
  image.src = font
  await image.decode()
  const c = document.createElement('canvas')
  c.width = image.width
  c.height = image.height
  const g = c.getContext('2d')!
  g.drawImage(image, 0, 0)
  const data = g.getImageData(0, 0, c.width, c.height), p = data.data
  // only black and white are drawn: the gray is what is seen through
  for (let i = 0; i < p.length; i += 4) if (p[i] !== p[i + 1] || (p[i] !== 0 && p[i] !== 255)) p[i + 3] = 0
  g.putImageData(data, 0, 0)
  return c
})())

export interface PreviewProps {
  items: readonly OsdItem[]
  grid: Grid
  digital: boolean
  names: boolean
  /** pixels across */
  width: number
  /** the outline of the one picked: the theme's accent */
  accent: string
  slots: ReadonlyMap<string, string>
  value(name: string): number | undefined
  selected: string | undefined
  onSelect(name: string): void
  onMove(item: OsdItem, x: number, y: number): void
}
/** A screen as the vehicle draws it; an item is dragged to its place. TP OSDConfigurator Visualizer.cs, LayoutControl.cs. */
export function Preview({ items, grid, digital, names, width, accent, slots, value, selected, onSelect, onMove }: PreviewProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [image, setImage] = useState<HTMLCanvasElement>()
  // drawn with every render, and so in a new theme's colors
  useTokens((s) => s.all)
  const drag = useRef<{ name: string; dx: number; dy: number }>(undefined)
  useEffect(() => {
    loadFont().then(setImage, () => undefined)
  }, [])
  // the picked one is drawn last, so it is over the others, and is the first to be taken hold of
  const drawn = items.filter((i) => (value(i.enabled) ?? 0) > 0).sort((a, b) => Number(a.name === selected) - Number(b.name === selected)).map((item) => {
    const { text, offset } = captionOf(item, names, slots), lines = text.split('\n')
    return { item, lines, x: (value(item.x) ?? 0) - offset, y: value(item.y) ?? 0, width: Math.max(1, ...lines.map((l) => l.length)) }
  })
  useEffect(() => {
    const sees = { skyTop: token('osdPreview.skyTop'), skyBottom: token('osdPreview.skyBottom'), groundTop: token('osdPreview.groundTop'), groundBottom: token('osdPreview.groundBottom'), line: token('osdPreview.line') }
    const c = canvas.current, g = c?.getContext('2d')
    if (!c || !g || !image) return
    c.width = grid.columns * W
    c.height = grid.rows * H
    const sky = g.createLinearGradient(0, 0, 0, c.height * 0.55)
    sky.addColorStop(0, sees.skyTop)
    sky.addColorStop(1, sees.skyBottom)
    g.fillStyle = sky
    g.fillRect(0, 0, c.width, c.height)
    const ground = g.createLinearGradient(0, c.height * 0.55, 0, c.height)
    ground.addColorStop(0, sees.groundTop)
    ground.addColorStop(1, sees.groundBottom)
    g.fillStyle = ground
    g.fillRect(0, c.height * 0.55, c.width, c.height)
    g.setLineDash([6, 6])
    g.strokeStyle = sees.line
    if (digital) g.strokeRect(0.5, 0.5, DJI.columns * W, DJI.rows * H)
    else {
      g.beginPath()
      g.moveTo(0, NTSC_ROWS * H + 0.5)
      g.lineTo(c.width, NTSC_ROWS * H + 0.5)
      g.stroke()
    }
    g.setLineDash([])
    g.imageSmoothingEnabled = false
    for (const { item, lines, x, y, width } of drawn) {
      lines.forEach((line, row) => [...line].forEach((ch, n) => {
        const code = ch.charCodeAt(0) & 0xff
        g.drawImage(image, (code % 16) * (W + 1), (code >> 4) * (H + 1), W, H, (x + n) * W, (y + row) * H, W, H)
      }))
      if (item.name !== selected) continue
      g.strokeStyle = accent
      g.lineWidth = 2
      g.strokeRect(x * W - 2, y * H - 1, width * W + 4, lines.length * H + 2)
    }
  })
  const cell = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * grid.columns, y: ((e.clientY - r.top) / r.height) * grid.rows }
  }
  const under = (at: { x: number; y: number }) => drawn.findLast((d) => at.x >= d.x && at.x < d.x + d.width && at.y >= d.y && at.y < d.y + d.lines.length)
  const now = items.find((i) => i.name === selected)
  return (
    <canvas ref={canvas} className="osd-view" style={{ width, aspectRatio: `${grid.columns * W}/${grid.rows * H}` }} tabIndex={0} role="application"
      aria-label="The screen's layout"
      onPointerDown={(e) => {
        const at = cell(e), hit = under(at)
        if (!hit || e.button !== 0) return
        onSelect(hit.item.name)
        drag.current = { name: hit.item.name, dx: at.x - (value(hit.item.x) ?? 0), dy: at.y - (value(hit.item.y) ?? 0) }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const at = cell(e), d = drag.current, item = d && items.find((i) => i.name === d.name)
        e.currentTarget.style.cursor = d ? 'grabbing' : under(at) ? 'grab' : ''
        if (!d || !item) return
        const to = onScreen(at.x - d.dx, at.y - d.dy, grid)
        if (to.x !== value(item.x) || to.y !== value(item.y)) onMove(item, to.x, to.y)
      }}
      onPointerUp={() => { drag.current = undefined }} onPointerCancel={() => { drag.current = undefined }}
      onKeyDown={(e) => {
        const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
        if (!by || !now) return
        e.preventDefault()
        const to = onScreen((value(now.x) ?? 0) + by[0]!, (value(now.y) ?? 0) + by[1]!, grid)
        onMove(now, to.x, to.y)
      }} />
  )
}
