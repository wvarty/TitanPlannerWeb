import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

export const pages: Page[] = [
  { id: 'esp8266', title: 'ESP8266 Setup', section: 'Optional Hardware', order: 344, View: lazy(() => import('./Esp8266.tsx')), keywords: 'wifi bridge module ssid password mavesp' },
]
