/** Septentrio and Unicore receivers as base stations: what they are told, as text. TP ExtLibs/Utilities/Septentrio.cs and Unicore.cs. */
import type { LatLngAlt } from './rtcm3.ts'

export const SEPTENTRIO_PORTS = 'USB1+USB2+COM1+COM2'
export const SEPTENTRIO_BAUD = 115200
/** it may run at any of these */
export const septentrioBauds = [115200, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 230400, 460800] as const
/** ms it has to answer a command, which it does by repeating it */
export const SEPTENTRIO_ANSWER = 1000
export const SEPTENTRIO_PING = 'gecm\n'
/** Its prompt ends with the port it is on: "USB1>". */
export const septentrioPort = (text: string): string | undefined => /(COM\d+|USB\d+|IP\d+|BT\d+)\s*>/i.exec(text)?.[1]
export const septentrioSerial = (port: string): string | undefined =>
  /^(USB|IP|BT)\d+$/i.test(port) ? undefined : `setCOMSettings,${port},baud${SEPTENTRIO_BAUD},bits8,No,bit1,none\n`

export const septentrioBase = (port: string): string[] => ['setPVTMode,Static,All,Auto\n', `setDataInOut,${port},Auto,+RTCMv3\n`]
export const septentrioPosition = (at: LatLngAlt | undefined): string[] => at
  ? [`setStaticPosGeodetic,Geodetic1,${at.lat.toFixed(9)},${at.lng.toFixed(9)},${at.alt.toFixed(4)},WGS84\n`, 'setPVTMode,Static,,Geodetic1\n']
  : ['setPVTMode,Static,,auto\n']

export interface SeptentrioCorrections {
  gps: boolean
  glonass: boolean
  galileo: boolean
  beidou: boolean
  /** MSM3, MSM4 or MSM7 */
  level: 'Lite' | 'Basic' | 'Full'
  /** s, 0.1 to 600 */
  interval: number
}
export function septentrioCorrections(port: string, c: SeptentrioCorrections): string[] {
  const msm = { Lite: 3, Basic: 4, Full: 7 }[c.level]
  const messages = ['RTCM1006', 'RTCM1033', 'RTCM1230', ...([['gps', 107], ['glonass', 108], ['galileo', 109], ['beidou', 112]] as const).flatMap(([k, n]) => (c[k] ? [`RTCM${n}${msm}`] : []))]
  return [`setRTCMv3Output,${port},${messages.join('+')}\n`, `setRTCMv3Interval,MSM3+MSM4+MSM7+RTCM1005|6+RTCM1033+RTCM1230,${c.interval.toFixed(1)}\n`]
}

/** A UM982 on its COM3, surveying for a minute. It is not waited for, in TP either. */
export const UNICORE_BAUD = 115200
export const unicoreBase = [
  'GPGGA COM3 1', 'mode base time 60 2 2.5', 'rtcm1006 com3 1', 'rtcm1033 com3 1', 'rtcm1074 com3 1', 'rtcm1124 com3 1', 'rtcm1084 com3 1', 'rtcm1094 com3 1', 'saveconfig',
].map((c) => `${c}\r\n`)
