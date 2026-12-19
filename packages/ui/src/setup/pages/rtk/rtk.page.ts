import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'
import { registerLaunchOption } from '../../../shell/files.ts'

/** TP InitialSetup.cs: first in Optional Hardware, connected or not. */
export const pages: Page[] = [
  { id: 'rtk', title: 'RTK/GPS Inject', section: 'Optional Hardware', order: 300, needs: 'none', View: lazy(() => import('./Rtk.tsx')), keywords: 'ntrip base station corrections rtcm survey u-blox septentrio unicore gps' },
]
registerLaunchOption('rtk', ({ rtk }) => void import('./start.ts').then((m) => m.startAtLaunch(String(rtk))))
