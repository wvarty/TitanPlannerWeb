import { faded, token } from '../../theme/tokens.ts'
import { family, type Zone } from '../look.ts'
import { fadeAt, type Fade, type Layout, type Rect } from './rules.ts'

/** how dark the outline of a line is; a text's is opaque */
const LINE_OUTLINE = 0.75

export type Align = 'left' | 'center' | 'right'
export interface TextOptions { align?: Align; bold?: boolean; alpha?: number }
export interface Colors { symbol: string; target: string; good: string; trend: string; caution: string; warning: string; /** the nose, the bank pointer and the way through the air */ reference: string }

/** Lines and text outlined in dark, which holds them against any sky, ground or video, and where each part of the HUD put itself. TP HudPainter.cs */
export class TitanPainter {
  readonly ctx: CanvasRenderingContext2D
  readonly l: Layout
  readonly colors: Colors
  readonly zones: Zone[] = []
  /** The rows in the corners and the lines at the tapes, as wide as their values can make them: what others keep clear of. */
  readonly taken: { leftHead?: Rect; rightHead?: Rect; leftFoot?: Rect; rightFoot?: Rect; speedCaption?: Rect; speedFoot?: Rect; altitudeFoot?: Rect } = {}
  /** how far out from its spine the speed tape reaches */
  speedReach = 0
  /** the column between the rows in the left corners, for the user's readouts */
  column = { top: 0, bottom: 0 }

  constructor(ctx: CanvasRenderingContext2D, l: Layout, colors: Colors) {
    this.ctx = ctx
    this.l = l
    this.colors = colors
  }

  /** A line over its dark outline. */
  stroke(build: (path: Path2D) => void, color: string, { width = this.l.line, alpha = 1, fade }: { width?: number; alpha?: number; fade?: Fade } = {}): void {
    const { ctx } = this, path = new Path2D()
    build(path)
    const draw = (of: string, opacity: number, wide: number) => {
      ctx.globalAlpha = opacity
      ctx.strokeStyle = fade ? this.#faded(fade, of) : of
      ctx.lineWidth = wide
      ctx.stroke(path)
    }
    ctx.lineCap = ctx.lineJoin = 'round'
    draw(token('hud.outline'), LINE_OUTLINE * alpha, width + 2 * this.l.outline)
    ctx.lineCap = 'butt'
    ctx.lineJoin = 'miter'
    draw(color, alpha, width)
    ctx.globalAlpha = 1
  }
  fill(build: (path: Path2D) => void, color: string, alpha = 1): void {
    const { ctx } = this, path = new Path2D()
    build(path)
    ctx.lineCap = ctx.lineJoin = 'round'
    ctx.globalAlpha = LINE_OUTLINE * alpha
    ctx.strokeStyle = token('hud.outline')
    ctx.lineWidth = 2 * this.l.outline
    ctx.stroke(path)
    ctx.globalAlpha = alpha
    ctx.fillStyle = color
    ctx.fill(path)
    ctx.globalAlpha = 1
  }
  #faded(f: Fade, color: string): CanvasGradient {
    const { ctx } = this, clear = faded(color, 0)
    if (f.kind === 'radial') {
      const g = ctx.createRadialGradient(f.x, f.y, f.inner, f.x, f.y, f.outer)
      g.addColorStop(0, color)
      g.addColorStop(1, clear)
      return g
    }
    const dx = f.kind === 'horizontal' ? f.outer : 0, dy = f.outer - dx, edge = (f.outer - f.inner) / (2 * f.outer)
    const g = ctx.createLinearGradient(f.x - dx, f.y - dy, f.x + dx, f.y + dy)
    for (const [at, of] of [[0, clear], [edge, color], [1 - edge, color], [1, clear]] as const) g.addColorStop(at, of)
    return g
  }

  /** The backings under the tapes, the heading and the mode, and the darker ones of the speed and altitude readouts. */
  plate(build: (path: Path2D) => void, readout = false): void {
    const path = new Path2D()
    build(path)
    this.ctx.fillStyle = token(readout ? 'hud.readout' : 'hud.plate')
    this.ctx.fill(path)
  }
  /** An arrow about a point, pointing `angle` degrees clockwise from straight up. */
  arrow(x: number, y: number, size: number, angle: number, color: string): void {
    const cos = Math.cos((angle * Math.PI) / 180), sin = Math.sin((angle * Math.PI) / 180)
    const at = (dx: number, dy: number) => [x + (dx * cos - dy * sin) * size, y + (dx * sin + dy * cos) * size] as const
    this.stroke((p) => {
      p.moveTo(...at(0, 0.5))
      p.lineTo(...at(0, -0.5))
      p.moveTo(...at(-0.32, -0.14))
      p.lineTo(...at(0, -0.5))
      p.lineTo(...at(0.32, -0.14))
    }, color)
  }

  /** in whole pixels, as TP draws and measures it */
  #font(size: number, bold: boolean): number {
    const px = Math.max(1, Math.round(size))
    this.ctx.font = `${bold ? 700 : 400} ${px}px ${family}`
    return px
  }
  readonly measure = (size: number, text: string, bold = false): number => {
    this.#font(size, bold)
    return this.ctx.measureText(text).width
  }
  /** Text with its digits and capitals centered on `y`; returns its width. */
  text(x: number, y: number, size: number, text: string, color: string, { align = 'left', bold = false, alpha = 1 }: TextOptions = {}): number {
    if (!text || size < 1 || alpha <= 0) return 0
    const { ctx } = this, px = this.#font(size, bold), base = y + 0.36 * px
    ctx.textAlign = align
    ctx.globalAlpha = alpha
    ctx.lineJoin = 'round'
    ctx.lineWidth = 2 * Math.max(1, 0.065 * px)
    ctx.strokeStyle = token('hud.outline')
    ctx.strokeText(text, x, base)
    ctx.fillStyle = color
    ctx.fillText(text, x, base)
    ctx.globalAlpha = 1
    return ctx.measureText(text).width
  }
  /** Drawn from the center, turned with the horizon. */
  turned(roll: number, draw: () => void): void {
    const { ctx, l } = this
    ctx.save()
    ctx.translate(l.cx, l.cy)
    ctx.rotate((-roll * Math.PI) / 180)
    draw()
    ctx.restore()
  }
  /** `text` where a fade has it. */
  fadedText(f: Fade, x: number, y: number, text: string, align: Align): void {
    this.text(x, y, this.l.small, text, this.colors.symbol, { align, alpha: fadeAt(f, x, y) })
  }
}

export const line = (path: Path2D, x1: number, y1: number, x2: number, y2: number): void => {
  path.moveTo(x1, y1)
  path.lineTo(x2, y2)
}
export const circle = (path: Path2D, x: number, y: number, r: number): void => {
  path.moveTo(x + r, y)
  path.arc(x, y, r, 0, 2 * Math.PI)
}
/** A closed shape of points about a place. */
export const shape = (path: Path2D, points: readonly (readonly [number, number])[]): void => {
  points.forEach(([x, y], i) => { if (i) path.lineTo(x, y); else path.moveTo(x, y) })
  path.closePath()
}
