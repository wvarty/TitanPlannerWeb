/** SETUP's Optional, TP's Optional Hardware, in TP InitialSetup.cs' order and with its conditions. */
import { lazy } from '../../../components/lazy.ts'
import type { Page, PageContext } from '../../../shell/PagedScreen.tsx'

const page = (id: string, title: string, order: number, View: Page['View'], more: Partial<Page> = {}): Page => ({ id, title, order, View, section: 'Optional', needs: 'vehicle', ...more })
const isTracker = (c: PageContext) => c.firmware === 'ArduTracker'

export const pages: Page[] = [
  page('gps-order', 'CAN GPS Order', 306, lazy(() => import('./GpsOrder.tsx')), { display: 'displayGPSOrder', keywords: 'GPS1_CAN_OVRIDE DroneCAN node' }),
  page('joystick', 'Joystick', 310, lazy(() => import('../../../joystick/JoystickPage.tsx')), { needs: 'none', keywords: 'gamepad controller RC override axis button', display: 'displayJoystick' }),
  page('compassmot', 'Compass/Motor Calib', 312, lazy(() => import('./CompassMot.tsx')), { display: 'displayCompassMotorCalib', keywords: 'compassmot interference current' }),
  page('rangefinder', 'Range Finder', 314, lazy(() => import('./RangeFinder.tsx')), { display: 'displayRangeFinder', keywords: 'RNGFND lidar sonar distance' }),
  page('airspeed', 'Airspeed', 316, lazy(() => import('./Airspeed.tsx')), { display: 'displayAirSpeed', keywords: 'ARSPD pitot' }),
  page('px4flow', 'PX4Flow', 318, lazy(() => import('./Px4Flow.tsx')), { display: 'displayPx4Flow', needs: 'none', keywords: 'focus lens' }),
  page('optflow', 'Optical Flow', 320, lazy(() => import('./OpticalFlow.tsx')), { display: 'displayOpticalFlow', keywords: 'FLOW_TYPE' }),
  page('osd-telemetry', 'OSD', 322, lazy(() => import('./Osd.tsx')), { display: 'displayOsd', keywords: 'telemetry rates minimosd SR0' }),
  page('gimbal', 'Camera Gimbal', 324, lazy(() => import('./Gimbal.tsx')), { display: 'displayCameraGimbal', keywords: 'mount MNT1 shutter camera trigger' }),
  page('tracker', 'Antenna tracker', 326, lazy(() => import('./AntennaTracker.tsx')), { display: 'displayAntennaTracker', shown: isTracker, keywords: 'yaw pitch servo' }),
  page('parachute', 'Parachute', 342, lazy(() => import('./Parachute.tsx')), { display: 'displayParachute', keywords: 'CHUTE' }),
  page('fft', 'FFT Setup', 348, lazy(() => import('./Fft.tsx')), { display: 'displayFFTSetup', keywords: 'INS_LOG_BAT vibration batch sampling' }),
]
