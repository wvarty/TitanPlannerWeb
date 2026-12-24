import type { HudData, HudOptions, HudStyle } from './data.ts'
import { drawLegacy } from './legacy/index.ts'
import type { Zone } from './look.ts'
import { drawRecon } from './recon/index.ts'
import { drawSnipes } from './snipes/index.ts'
import { drawTitan } from './titan/index.ts'

const painters: Record<HudStyle, typeof drawTitan> = { titan: drawTitan, snipes: drawSnipes, recon: drawRecon, legacy: drawLegacy }
/** Draws one frame of the HUD, in the style chosen. The canvas is already sized; `dpr` is its pixels per CSS pixel. */
export const drawHud = (ctx: CanvasRenderingContext2D, width: number, height: number, dpr: number, d: HudData, o: HudOptions, now: number): Zone[] =>
  painters[o.style](ctx, width, height, dpr, d, o, now)
