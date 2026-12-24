import type { Page } from '../shell/PagedScreen.tsx'

const found = import.meta.glob<{ pages: Page[] }>('./pages/**/*.page.ts', { eager: true })
/** the section of SETUP they are listed under, between Hardware and Optional */
export const CONFIG_SECTION = 'Software'
/**
 * TP SoftwareConfig.cs, its list in its order. By the maintainer they are a section of SETUP and no screen of their own (F-66):
 * their places come after Hardware's, which end at 240, and before Optional's, which start at 300. What was
 * its Planner page is the screen `settings`.
 */
export const configPages: readonly Page[] = Object.values(found).flatMap((m) => m.pages).map((p) => ({ ...p, section: CONFIG_SECTION, order: 250 + p.order / 2 }))
