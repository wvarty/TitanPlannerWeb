import { PagedScreen, type Page } from '../shell/PagedScreen.tsx'
import { usePluginPages } from '../plugins/parts.tsx'

const found = import.meta.glob<{ pages: Page[] }>('./pages/**/*.page.ts', { eager: true })
/** TP SoftwareConfig.cs, its list in its order. */
export const configPages: readonly Page[] = Object.values(found).flatMap((m) => m.pages)
export default function Config() {
  return <PagedScreen screen="config" pages={usePluginPages('config', configPages)} first="planner" label="Config pages" />
}
