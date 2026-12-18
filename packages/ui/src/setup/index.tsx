import { PagedScreen, type Page } from '../shell/PagedScreen.tsx'
import { usePluginPages } from '../plugins/parts.tsx'

const found = import.meta.glob<{ pages: Page[] }>('./pages/**/*.page.ts', { eager: true })
/** TP InitialSetup.cs, its list in its order. */
export const setupPages: readonly Page[] = Object.values(found).flatMap((m) => m.pages)
export default function Setup() {
  return <PagedScreen screen="setup" pages={usePluginPages('setup', setupPages)} first="firmware" label="Setup pages" />
}
