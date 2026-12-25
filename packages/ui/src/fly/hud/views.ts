/**
 * What the HUD's place on FLY can show, in the order of its menu. Each says what draws it, what of the HUD's options is its own
 * and what it adds to the menu; the vehicle's data, the size, the plugins and the rest of the menu are the same for all of them.
 * One that is drawn in another way than on the HUD's canvas brings its own `View`.
 */
import type { ComponentType } from 'react'
import type { MenuEntry } from '../../components/index.ts'
import { Hud, type HudProps } from '../../hud/Hud.tsx'
import type { HudOptions, HudPart, HudTextSize } from '../../hud/index.ts'
import { hudColors, reconColors, snipesColors, type HudColors } from '../../hud/look.ts'
import { writeSetting } from '../../stores/settings.ts'
import { hudStyles } from '../../stores/themes.ts'

export { hudStyleKey as STYLE } from '../../stores/themes.ts'
export const TEXT = 'HUD_TitanTextSize'
/** Snipes' and Recon's grid on the ground, on until turned off */
export const MESH = 'HUD_GroundMesh'
export interface HudChoices { textSize: HudTextSize; /** the brown ground */ altGround: boolean; mesh: boolean; /** the person's, or none */ color: string }
export interface HudView {
  id: string
  /** in the menu, and as TP's setting has it */
  label: string
  View: ComponentType<HudProps>
  /** TP's Alt Ground Color, the brown one, is on until it is turned off */
  brown?: true
  /** its ground has one color, whatever TP's Alt Ground Color says */
  oneGround?: true
  /** what of HUD Items it has no switch for (items.ts) */
  without?: readonly HudPart[]
  options(c: HudChoices): Partial<HudOptions>
  menu?(c: HudChoices): MenuEntry[]
}

const drawn = (own: string, { text, target, sky, ground }: HudColors) => ({ color: own || text, target, sky, ground })
export const textSizes: { id: HudTextSize; label: string }[] = [{ id: 'large', label: 'Large' }, { id: 'medium', label: 'Medium' }, { id: 'small', label: 'Small' }]
const meshItem = (c: HudChoices): MenuEntry => ({ label: '3D Ground Mesh', checked: c.mesh, onSelect: () => writeSetting(MESH, !c.mesh) })
export const hudViews: readonly HudView[] = [
  {
    // TP AddHudItemsMenu: GPS is there with the Legacy style only, as the Titan HUD has none (the main bar has the GPS)
    id: 'titan', label: hudStyles.titan, View: Hud, without: ['gps'],
    options: (c) => ({ style: 'titan', textSize: c.textSize, ...drawn(c.color, hudColors(c.altGround)) }),
    menu: (c) => [{ label: 'Font Size', items: textSizes.map((s) => ({ label: s.label, checked: c.textSize === s.id, onSelect: () => writeSetting(TEXT, s.label) })) }],
  },
  {
    // an instrument of its own colors
    id: 'snipes', label: hudStyles.snipes, View: Hud, brown: true,
    options: (c) => ({ style: 'snipes', ...drawn(c.color, snipesColors(c.altGround)), mesh: c.mesh }),
    menu: (c) => [meshItem(c)],
  },
  { id: 'recon', label: hudStyles.recon, View: Hud, oneGround: true, without: ['aoa'], options: (c) => ({ style: 'recon', ...drawn(c.color, reconColors()), mesh: c.mesh }), menu: (c) => [meshItem(c)] },
  { id: 'legacy', label: hudStyles.legacy, View: Hud, options: (c) => ({ style: 'legacy', ...drawn(c.color, hudColors(c.altGround)) }) },
]
/** Whether a view has the brown ground: the person's choice, and the view's own until there is one. */
export const isAltGround = (v: HudView, set: boolean | undefined): boolean => set ?? v.brown ?? false
/** The one in the setting, by its label; before a theme or a HUD was chosen, the theme's. */
export const hudView = (setting: string, theme: string): HudView => hudViews.find((v) => v.label === setting) ?? hudViews.find((v) => v.id === theme) ?? hudViews[0]!
