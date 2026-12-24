import { token } from '../../theme/tokens.ts'
import { family } from '../look.ts'

const inks = new Map<string, number>()
/** How far right of its origin a character's ink goes, in a font 5 px larger than the one asked for. */
function ink(ctx: CanvasRenderingContext2D, size: number, char: string): number {
  const key = `${size} ${char}`
  let right = inks.get(key)
  if (right === undefined) {
    ctx.font = `${size + 5}px ${family}`
    ctx.textAlign = 'left'
    right = ctx.measureText(char).actualBoundingBoxRight
    if (inks.size > 4000) inks.clear()
    inks.set(key, right)
  }
  return right
}
/** What a character takes: its ink and 2 px, in whole pixels, scaled back to the size asked for. A space is a 150th of the HUD's width. */
export const advance = (ink: number, size: number, hudWidth: number): number => (Math.trunc(Math.max(hudWidth / 150, ink) + 2) * size) / (size + 5)

/** Text as TP HUD.cs drawstring has it: each character outlined and set by its own ink, `y` the top of the line, `x` its left or, centered, its middle. */
export class LegacyText {
  readonly ctx: CanvasRenderingContext2D
  readonly #width: number
  constructor(ctx: CanvasRenderingContext2D, width: number) {
    this.ctx = ctx
    this.#width = width
  }
  #advances = (text: string, size: number): number[] => [...text].map((c) => advance(c === ' ' ? 0 : ink(this.ctx, size, c), size, this.#width))
  /** TP calcsize */
  width = (text: string, size: number): number => Math.trunc(this.#advances(text, size).reduce((a, b) => a + b, 0))
  draw(text: string, size: number, color: string, x: number, y: number, center = false): void {
    if (!text || size <= 0) return
    const { ctx } = this, advances = this.#advances(text, size)
    if (center) x -= Math.trunc(advances.reduce((a, b) => a + b, 0)) / 2
    ctx.font = `${size}px ${family}`
    ctx.textAlign = 'left'
    ctx.lineJoin = 'round'
    ctx.lineWidth = (2 * size) / (size + 5)
    ctx.strokeStyle = token('hud.outline')
    ctx.fillStyle = color
    // Arial's ascent, from the top of the line to the baseline
    const base = y + 0.905 * size
    for (const [i, char] of [...text].entries()) {
      if (char !== ' ') {
        ctx.strokeText(char, x, base)
        ctx.fillText(char, x, base)
      }
      x += advances[i]!
    }
  }
}
