/** The downlink of a microdrones aircraft, made up from any vehicle. TP Controls/SerialOutputMD.cs. */
export interface MicrodronesState {
  lat: number
  lng: number
  /** meters above home */
  alt: number
  gpshdop: number
  satcount: number
  groundspeed: number
  groundcourse: number
  verticalspeed: number
  roll: number
  pitch: number
  yaw: number
  press_temp: number
  mx: number
  my: number
  mz: number
}
const RAD = Math.PI / 180

/** A number as .NET prints one without a format, but never with an exponent, which the format doesn't have. */
function plain(v: number, digits = 15): string {
  const s = String(Number(v.toPrecision(digits)))
  return s.includes('e') ? v.toFixed(12).replace(/\.?0+$/, '') : s
}
const float = (v: number): string => plain(v, 7)

/** The sum of the characters, inverted, in decimal after the last comma */
export function microdronesLine(line: string): string {
  let sum = 0
  for (const c of line) sum = (sum + c.charCodeAt(0)) & 0xff
  return `${line}${sum ^ 0xff}\r\n`
}

/** Week and second since GPS time began, from UTC as TP has it: without the leap seconds. */
export function gpsWeek(ms: number): { week: number; seconds: number } {
  const s = Math.floor((ms - Date.UTC(1980, 0, 6)) / 1000)
  return { week: Math.floor(s / 604800), seconds: s % 604800 }
}

/** One round's lines; there are ten a second, and `counter` counts them. */
export function microdronesRound(s: MicrodronesState, counter: number, ms: number): string {
  const { week, seconds } = gpsWeek(ms)
  // TP GetGeo: earth-centered, on a sphere but for the poles, with the altitude at a ten-thousandth
  const a = 6378137, f = 1 / 298.257223563, esq = 2 * f - f * f, alt = s.alt * 0.0001
  const [lat, lng] = [s.lat * RAD, s.lng * RAD]
  const x = (a + alt) * Math.cos(lat) * Math.cos(lng), y = (a + alt) * Math.cos(lat) * Math.sin(lng), z = ((1 - esq) * a + alt) * Math.sin(lat)
  const course = s.groundcourse * RAD
  return [
    '#1,28,07,2,1,1,1,2,16000,0,2,',
    `#4,${Math.trunc(counter / 10)},${seconds},${week},25,`,
    `#5,${plain(x * 100)},${plain(y * 100)},${plain(z * 100)},${plain(s.gpshdop + 0.01)},${s.satcount},`,
    `#6,${plain(s.groundspeed * Math.sin(course))},${plain(s.groundspeed * Math.cos(course))},${float(s.verticalspeed)},2,`,
    `#7,${plain(s.roll * RAD)},${plain(s.pitch * RAD)},${plain(s.yaw * RAD)},`,
    `#8,${float(s.alt)},${float(s.alt)},${float(s.press_temp)},`,
    `#9,${float(s.mx)},${float(s.my)},${float(s.mz)},`,
  ].map(microdronesLine).join('')
}
