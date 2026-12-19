import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

export const pages: Page[] = [{
  id: 'osd', title: 'Onboard OSD', order: 60, display: 'displayOSD', shown: (c) => c.connected && [...c.params.keys()].some((n) => n.startsWith('OSD')), keywords: 'OSD screen layout DisplayPort MSP analog video',
  View: lazy(() => import('./Osd.tsx')),
}]
