import type { HudColors } from '@tpn/core/theme/index.ts'
import type { HudData } from './data.ts'
import { GRID_STEPS, groundGrid } from './geometry.ts'

/** TP's HUD in its default theme, TitanDynamics.mpsystheme (core/src/theme hudColors), for who is given no other */
export const theme: HudColors = { text: '#F8F8F8', target: '#FF911B', sky: ['#4A90C9', '#9DC4DB'], ground: ['#8BA51E', '#364205'] }
/** with Alt Ground Color. TP FlightData.cs groundColorToolStripMenuItem_Click */
export const BROWN: HudColors['ground'] = ['#934E01', '#3C2104']
/** what TP has without a link: .NET Color.LightGray */
export const LIGHT_GRAY = '#D3D3D3'
/** around text and lines, which holds them against any sky, ground or video */
export const OUTLINE = '#262728'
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
