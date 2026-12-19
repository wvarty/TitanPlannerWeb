import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

/** TP InitialSetup.cs: in Optional Hardware, while connected. */
export const pages: Page[] = [
  { id: 'cubeid', title: 'CubeID Update', section: 'Optional Hardware', order: 302, needs: 'link', View: lazy(() => import('./CubeId.tsx')), keywords: 'remote id CubePilot SERIAL_PASS2 SERIAL_PASSTIMO firmware' },
]
