import { MAV_TYPE } from '@tpn/core/mavlink/generated/enums.ts'

// Top views, nose up, about 44 units across, centered on 0 0.
const plane = 'M0 -20 C1.8 -20 2.6 -17 2.6 -13.500 V-7.500 L21 4.500 V8 L2.600 3 V12.500 L8 17 V19.500 L0 17.500 L-8 19.500 V17 L-2.600 12.500 V3 L-21 8 V4.500 L-2.600 -7.500 V-13.500 C-2.600 -17 -1.800 -20 0 -20Z'
const copter = 'M-2.5 -13 L0 -18 L2.5 -13 L3.6 -5.8 L9.9 -12 A6.500 6.500 0 1 1 12 -9.900 L5.800 -3.600 V3.600 L12 9.900 A6.500 6.500 0 1 1 9.900 12 L3.600 5.800 H-3.600 L-9.900 12 A6.500 6.500 0 1 1 -12 9.900 L-5.800 3.600 V-3.600 L-12 -9.900 A6.500 6.500 0 1 1 -9.900 -12 L-3.600 -5.800Z'
const heli = 'M0 -13 C4 -13 5.500 -8 5.500 -3 C5.500 2 4 5 1.500 6.500 V16 H5 V18.500 H-5 V16 H-1.500 V6.500 C-4 5 -5.500 2 -5.500 -3 C-5.500 -8 -4 -13 0 -13Z M-18.500 -16.500 L-16.500 -18.500 L18.500 12.500 L16.500 14.500Z M16.500 -18.500 L18.500 -16.500 L-16.500 14.500 L-18.500 12.500Z'
const vtol = `${plane} M-13 -12 a3.500 3.500 0 1 0 .01 0Z M13 -12 a3.500 3.500 0 1 0 .01 0Z M-13 10 a3.500 3.500 0 1 0 .01 0Z M13 10 a3.500 3.500 0 1 0 .01 0Z`
const rover = 'M0 -19 L8 -12 V-11 H12 V-3 H8 V4 H12 V13 H8 V16 H-8 V13 H-12 V4 H-8 V-3 H-12 V-11 H-8 V-12Z'
const boat = 'M0 -20 C6 -13 8 -6 8 2 V16 H-8 V2 C-8 -6 -6 -13 0 -20Z'
const sub = 'M0 -19 C5 -19 6 -14 6 -8 V8 L11 14 V17 H-11 V14 L-6 8 V-8 C-6 -14 -5 -19 0 -19Z'
const tracker = 'M0 -19 L5 -9 H2 V-5.800 A6 6 0 1 1 -2 -5.800 V-9 H-5Z'

const shapes = new Map<number, string>([
  [MAV_TYPE.FIXED_WING, plane], [MAV_TYPE.GROUND_ROVER, rover], [MAV_TYPE.SURFACE_BOAT, boat], [MAV_TYPE.SUBMARINE, sub],
  [MAV_TYPE.HELICOPTER, heli], [MAV_TYPE.COAXIAL, heli], [MAV_TYPE.ANTENNA_TRACKER, tracker],
  [MAV_TYPE.VTOL_TAILSITTER_DUOROTOR, plane], [MAV_TYPE.VTOL_TAILSITTER_QUADROTOR, plane], [MAV_TYPE.VTOL_TILTROTOR, vtol],
  [MAV_TYPE.VTOL_FIXEDROTOR, vtol], [MAV_TYPE.VTOL_TAILSITTER, plane], [MAV_TYPE.VTOL_TILTWING, vtol],
])
export const vehicleShape = (type: number): string => shapes.get(type) ?? copter
