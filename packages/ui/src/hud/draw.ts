import type { HudData, HudOptions } from './data.ts'
import { drawLegacy } from './legacy/index.ts'
import type { Zone } from './look.ts'
import { drawTitan } from './titan/index.ts'

/** Draws one frame of TP's HUD, in the style chosen. The canvas is already sized; `dpr` is its pixels per CSS pixel. */
export const drawHud = (ctx: CanvasRenderingContext2D, width: number, height: number, dpr: number, d: HudData, o: HudOptions, now: number): Zone[] =>
  (o.style === 'legacy' ? drawLegacy : drawTitan)(ctx, width, height, dpr, d, o, now)
