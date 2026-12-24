import { token } from '../theme/tokens.ts'
import type { HudData } from './data.ts'
import { GRID_STEPS, groundGrid } from './geometry.ts'

/** What is behind the marks, from the top to the bottom of each, and what the marks are drawn in. TP ThemeManager.cs, the theme's HudText and so on */
export interface HudColors { text: string; target: string; sky: readonly [string, string]; ground: readonly [string, string] }
/** The theme's, for Titan and Legacy. `alt`: with Alt Ground Color, TP FlightData.cs groundColorToolStripMenuItem_Click */
export const hudColors = (alt = false): HudColors => ({
  text: token('hud.text'), target: token('hud.target'), sky: [token('hud.skyTop'), token('hud.skyBottom')],
  ground: alt ? [token('hud.altGroundTop'), token('hud.altGroundBottom')] : [token('hud.groundTop'), token('hud.groundBottom')],
})
/** Snipes' own: an instrument's. */
export const snipesColors = (alt = false): HudColors => ({
  text: token('hud.snipes.text'), target: token('hud.snipes.target'), sky: [token('hud.snipes.skyTop'), token('hud.snipes.skyBottom')],
  ground: alt ? [token('hud.snipes.altGroundTop'), token('hud.snipes.altGroundBottom')] : [token('hud.snipes.groundTop'), token('hud.snipes.groundBottom')],
})
/** Recon's HUD in the theme's HUD colors, the same in dark and in light. The Recon theme has its own for it: dark, with its signal color. */
export const reconColors = (): HudColors => ({
  text: token('hud.recon.text'), target: token('hud.recon.target'), sky: [token('hud.recon.skyTop'), token('hud.recon.skyBottom')], ground: [token('hud.recon.groundTop'), token('hud.recon.groundBottom')],
})
/** HUDT.resx Font, and what has its measures where it isn't there */
export const family = 'Arial, "Liberation Sans", Arimo, Helvetica, sans-serif'

/** Where a mark that opens a window was drawn, in CSS pixels. Snipes has one for each GPS too. */
export interface Zone { id: 'ekf' | 'vibe' | 'prearm' | 'gps1' | 'gps2'; x: number; y: number; w: number; h: number }

/** The grid on the ground, in the HUD's color; `weight` brightens it on a large HUD. TP HudPainter.cs DrawGroundGrid */
export function grid(ctx: CanvasRenderingContext2D, g: { H: number; ppd: number }, color: string, d: Pick<HudData, 'pitch' | 'heading' | 'north' | 'east' | 'height'>, weight: number) {
  const paths: (Path2D | undefined)[] = []
  const { odd } = groundGrid(g, d, (step) => (paths[step] ??= new Path2D()))
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = 1
  paths.forEach((path, i) => {
    if (!path) return
    const step = i % (GRID_STEPS + 1)
    ctx.globalAlpha = 0.3 * weight * (step === GRID_STEPS ? 1 : (step + 0.5) / GRID_STEPS) * (i > GRID_STEPS ? odd : 1)
    ctx.stroke(path)
  })
  ctx.restore()
}
