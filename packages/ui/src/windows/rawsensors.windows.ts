import { lazy } from '../components/lazy.ts'
import type { AppWindow } from './registry.ts'

export const windows: AppWindow[] = [{
  id: 'rawsensors', title: 'Raw Sensors', width: 900, needsVehicle: true, keywords: 'gyro accelerometer radio in servo out raw view',
  View: lazy(() => import('./rawsensors.tsx')), tool: { group: 'Vehicle', text: 'A graph of the accelerometers and gyros, and the radio and servo pulses' },
}]
