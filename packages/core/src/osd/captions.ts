/** What the preview writes for an item, in the codes of ArduPilot's OSD font. TP ConfigOSD.cs OsdItemCaptionProvider, Symbols.cs. */
import { slotOf, type OsdItem } from './config.ts'

const S = {
  m: 0xb9, altM: 0xb1, battFull: 0x90, rssi: 0x01, volt: 0x06, amp: 0x9a, mah: 0x07, ms: 0x9f, kmh: 0xa1, degree: 0xa8, percent: 0x25, rpm: 0xe0, airspeed: 0xe1, groundspeed: 0xe2,
  satL: 0x1e, satR: 0x1f, hdopL: 0xbd, hdopR: 0xbe, home: 0xbf, arrow: 0x60, ahH: 0x80, ahLeft: 0x26, ahRight: 0x27, ahCenter: 0x7e, north: 0x18, south: 0x19, east: 0x1a,
  headingDivided: 0x1c, headingLine: 0x1d, up: 0xa3, celsius: 0x0e, lat: 0xa6, long: 0xa7, disarmed: 0xe9, rollL: 0xeb, pitchUp: 0xec, pitchDown: 0xed, xerr: 0xee, dist: 0x22, fly: 0x9c,
  eff: 0xf2, mw: 0xf4, clock: 0xbc, kilo: 0x4b, fence: 0xf5, rangefinder: 0xf7, linkQuality: 0xf8, sidebar: 0x13,
} as const
const s = (strings: TemplateStringsArray, ...codes: number[]): string => strings.map((t, i) => t + (i < codes.length ? String.fromCharCode(codes[i]!) : '')).join('')

const speed = s`${S.airspeed}10${S.ms}`, volts = s`${S.battFull + 1}11.8${S.volt}`, cell = s`${S.battFull + 1}3.85${S.volt}`
const amps = s`8.3${S.amp}`, used = s`125${S.mah}`, warm = s`25${S.celsius}`, bar = S.ahH + 4
/** The text, and how many columns right of its own place it starts less: -2 is two to the right. */
const CAPTIONS: Readonly<Record<string, string | readonly [text: string, offset: number]>> = {
  ASPEED: speed, ASPD1: speed, ASPD2: speed, ESCRPM: s`10${S.kilo}${S.rpm}`, HDOP: s`${S.hdopL}${S.hdopR}10.2`, ALTITUDE: [s`11${S.altM}`, -2],
  BAT_VOLT: volts, BAT2_VLT: volts, RESTVOLT: volts, RSSI: s`${S.rssi}93`, CURRENT: amps, CURRENT2: amps, ESCAMPS: amps, FLTMODE: s`STAB${S.disarmed}`,
  SATS: s`${S.satL}${S.satR}13`, BATUSED: [used, -1], BAT2USED: [used, -1],
  HORIZON: [s`${bar}${bar}${bar}${S.ahLeft}${S.ahCenter}${S.ahRight}${bar}${bar}${bar}`, 4],
  COMPASS: [s`${S.north}${S.headingLine}${S.headingDivided}${S.headingLine}${S.east}${S.headingLine}${S.headingDivided}${S.headingLine}${S.south}`, 4],
  GPSLONG: s`${S.long}  30.5003901`, GPSLAT: s`${S.lat}  50.3534305`, HOME: s`${S.home}${S.arrow} 101${S.m}`, GSPEED: s`${S.groundspeed}${S.arrow} 17${S.kmh}`,
  PITCH: s`${S.pitchDown} 10${S.degree}`, ROLL: s`${S.rollL}  3${S.degree}`, VSPEED: s`${S.up} 0${S.ms}`, THROTTLE: [s`0${S.percent}`, -2], HEADING: [s`32${S.degree}`, -1],
  LINK_Q: s`99${S.linkQuality}`, RNGF: s`${S.rangefinder} 1.23${S.m}`, FENCE: s`${S.fence}`, AVGCELLV: cell, CELLVOLT: cell, VTX_PWR: s`25${S.mw}`, CALLSIGN: 'TOPGUN', PLUSCODE: 'MP97+Q6H',
  SIDEBARS: [s`${S.sidebar}           ${S.sidebar}`, -4], CLK: s`${S.clock}12:00`, ATEMP: warm, BTEMP: warm, TEMP: warm, ESCTEMP: warm, EFF: s`${S.eff}100${S.mah}`,
  CLIMBEFF: s`${S.pitchUp}${S.eff}2.1${S.m}`, FLTIME: s`${S.fly}03:00`, DIST: s`${S.dist}`, XTRACK: s`${S.xerr}`,
}
export interface Caption {
  /** each character a code of the font */
  readonly text: string
  /** columns it starts left of its place */
  readonly offset: number
}
/** The font has digits with the point beside them, so that "11.8" takes three characters. */
const joinPoints = (text: string): string =>
  text.replace(/(\d)\.(\d)/g, (_, a: string, b: string) => String.fromCharCode(192 + Number(a), 208 + Number(b)))

/** `slots`: the parameter in each slot of screens 5 and 6, "" for none; undefined until the vehicle has told. */
export function captionOf(item: OsdItem, names: boolean, slots?: ReadonlyMap<string, string>): Caption {
  if (names) return { text: item.name, offset: 0 }
  const slot = slotOf(item)
  if (slot) {
    const parameter = slots?.get(`${slot.screen}/${slot.index}`)
    return { text: parameter === undefined ? item.name : parameter || `${item.name} (NOT SET)`, offset: 0 }
  }
  const c = CAPTIONS[item.name] ?? item.name
  const [text, offset] = typeof c === 'string' ? [c, 0] as const : c
  return { text: joinPoints(text), offset }
}
