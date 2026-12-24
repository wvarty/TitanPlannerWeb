import { configPages } from '../config/index.ts'
import { PagedScreen, type Page } from '../shell/PagedScreen.tsx'
import { usePluginPages } from '../plugins/parts.tsx'

const found = import.meta.glob<{ pages: Page[] }>('./pages/**/*.page.ts', { eager: true })
/**
 * TP InitialSetup.cs, its list in its order, with SoftwareConfig.cs' between its two kinds of hardware. By the maintainer the three
 * sections are Hardware (TP's Mandatory Hardware), Software (its CONFIG tab) and Optional (its Optional Hardware): F-66.
 */
export const setupPages: readonly Page[] = [...Object.values(found).flatMap((m) => m.pages), ...configPages]
export default function Setup() {
  return <PagedScreen screen="setup" pages={usePluginPages(setupPages)} first="firmware" label="Setup pages" />
}
