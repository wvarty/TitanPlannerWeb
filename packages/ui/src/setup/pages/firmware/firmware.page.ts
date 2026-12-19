import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

/** TP InitialSetup.cs: ConfigFirmwareManifest, or ConfigFirmwareDisabled while connected. */
export const pages: Page[] = [
  { id: 'firmware', title: 'Install Firmware', order: 10, needs: 'none', View: lazy(() => import('./Firmware.tsx')), keywords: 'flash upload apj px4 hex dfu bootloader beta dev stable copter plane rover' },
]
