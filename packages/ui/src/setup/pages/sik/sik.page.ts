import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

/** TP InitialSetup.cs: in Optional Hardware, connected or not. */
export const pages: Page[] = [
  { id: 'sik', title: 'Sik Radio', section: 'Optional Hardware', order: 304, needs: 'none', View: lazy(() => import('./Sik.tsx')), keywords: '3dr rfd900 telemetry radio netid air speed firmware modem' },
]
