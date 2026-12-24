/** SETUP's Hardware, TP's Mandatory Hardware, in TP InitialSetup.cs' order and with its conditions. */
import { lazy } from '../../../components/lazy.ts'
import type { Page, PageContext } from '../../../shell/PagedScreen.tsx'

const has = (c: PageContext, ...names: string[]) => names.some((n) => c.params.has(n))
const value = (c: PageContext, name: string) => (c.params.get(name) as { value: number } | undefined)?.value ?? 0
const isPlane = (c: PageContext) => c.firmware === 'ArduPlane' || c.firmware === 'Ateryx'
const isCopter = (c: PageContext) => c.firmware === 'ArduCopter2'
const isQuadplane = (c: PageContext) => isPlane(c) && value(c, 'Q_ENABLE') === 1
const newFrame = (c: PageContext) => has(c, 'FRAME_CLASS', 'Q_FRAME_CLASS')
const page = (id: string, title: string, order: number, View: Page['View'], shown?: Page['shown'], keywords?: string): Page =>
  ({ id, title, order, View, section: 'Hardware', needs: 'vehicle', ...(shown && { shown: (c) => !c.connected || c.params.size === 0 || shown(c) }), ...(keywords && { keywords }) })

/** One that is only listed once the vehicle is known to need it. */
const known = (id: string, title: string, order: number, View: Page['View'], shown: NonNullable<Page['shown']>, keywords?: string): Page => ({ ...page(id, title, order, View, shown, keywords), shown })

export const pages: Page[] = [
  known('heli', 'Heli Setup', 100, lazy(() => import('./Heli.tsx')), (c) => has(c, 'H_SV_MAN', 'H_RSC_MODE', 'H_COL_MIN'), 'swashplate collective rotor tail'),
  // before Copter 3.5
  known('frame-old', 'Frame Type', 105, lazy(() => import('./FrameOld.tsx')), (c) => has(c, 'FRAME') && !newFrame(c)),
  page('frame', 'Frame Type', 110, lazy(() => import('./Frame.tsx')), newFrame, 'FRAME_CLASS FRAME_TYPE'),
  page('accel', 'Accel Calibration', 120, lazy(() => import('./Accel.tsx')), undefined, 'accelerometer level'),
  page('compass', 'Compass', 130, lazy(() => import('./Compass.tsx')), undefined, 'magnetometer calibration'),
  page('radio', 'Radio Calibration', 140, lazy(() => import('./Radio.tsx')), undefined, 'RC transmitter bind'),
  page('motors', 'Motor Setup', 150, lazy(() => import('./Motors.tsx')), undefined, 'motor test order'),
  page('servos', 'Servo Output', 160, lazy(() => import('./Servos.tsx')), undefined, 'SERVO_FUNCTION trim'),
  page('surfaces', 'Control Surfaces', 165, lazy(() => import('./Surfaces.tsx')), isPlane, 'aileron elevator rudder reverse'),
  page('serial', 'Serial Ports', 170, lazy(() => import('./Serial.tsx')), undefined, 'UART baud protocol'),
  page('esc', 'ESC Calibration', 180, lazy(() => import('./Esc.tsx'))),
  page('battery', 'Battery Monitor', 190, lazy(() => import('./Battery.tsx')), undefined, 'voltage current'),
  page('modes', 'Flight Modes', 200, lazy(() => import('./Modes.tsx')), undefined, 'aux functions RC options'),
  page('failsafe', 'FailSafe', 210, lazy(() => import('./Failsafe.tsx'))),
  page('initial-tune', 'Initial Tune Params', 220, lazy(() => import('./InitialTune.tsx')), (c) => isCopter(c) || isQuadplane(c), 'props battery'),
  page('hwid', 'HW ID', 230, lazy(() => import('./HwId.tsx')), undefined, 'sensors device'),
  page('adsb', 'ADSB', 240, lazy(() => import('./Adsb.tsx')), undefined, 'transponder avoidance'),
]
