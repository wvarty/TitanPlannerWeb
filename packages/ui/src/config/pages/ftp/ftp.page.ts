import { lazy } from '../../../components/lazy.ts'
import { MAV_PROTOCOL_CAPABILITY } from '@tgcs/core/mavlink/generated/enums.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'
import { useVehicles } from '../../../stores/vehicles.ts'

const hasFtp = (): boolean => {
  const { selected, vehicles } = useVehicles.getState()
  return ((selected === undefined ? 0 : vehicles[selected]?.capabilities ?? 0) & MAV_PROTOCOL_CAPABILITY.FTP) !== 0
}
export const pages: Page[] = [
  { id: 'mavftp', title: 'MAVFtp', order: 70, needs: 'link', display: 'displayMavFTP', shown: (c) => c.connected && hasFtp(), keywords: 'files SD card logs scripts download upload', View: lazy(() => import('./Ftp.tsx')) },
]
