import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

/** TP InitialSetup.cs: ConfigSecureAP, while nothing is connected. */
export const pages: Page[] = [
  { id: 'security', title: 'Security', section: 'Advanced', order: 630, needs: 'no vehicle', View: lazy(() => import('./Security.tsx')), keywords: 'secure boot sign key firmware bootloader' },
]
