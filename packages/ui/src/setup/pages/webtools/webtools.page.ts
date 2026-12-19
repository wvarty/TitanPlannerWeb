/** SETUP's Web Tools: the websites for the hardware around the autopilot. TP InitialSetup.cs, ConfigWebPage.cs */
import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

const site = (name: 'Am32' | 'TitanLrs' | 'Backpack' | 'EdgeTx') => lazy(async () => ({ default: (await import('./WebTool.tsx'))[name] }))
const page = (id: string, title: string, order: number, View: Page['View'], keywords: string): Page => ({ id, title, order, View, section: 'Web Tools', needs: 'none', keywords })
export const pages: Page[] = [
  { ...page('am32', 'AM32', 510, site('Am32'), 'ESC configurator passthrough website'), display: 'displayMotorTest' },
  page('titanlrs', 'TitanLRS', 520, site('TitanLrs'), 'ELRS receiver transmitter flasher website'),
  page('backpack', 'Backpack', 530, site('Backpack'), 'ELRS WiFi telemetry 10.0.0.1 website'),
  page('edgetx', 'EdgeTX Buddy', 540, site('EdgeTx'), 'radio transmitter firmware flasher website'),
]
