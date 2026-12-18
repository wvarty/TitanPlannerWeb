/** The settings of an ESP8266 Wi-Fi bridge running MAVESP8266, which are parameters of its own component. TP ConfigHWESP8266.cs. */
export interface EspSettings {
  ssid: string
  password: string
  channel: number
  baud: number
  /** it joins this network instead of making it */
  join: boolean
  ip: string
  gateway: string
  subnet: string
}
export interface EspState extends EspSettings { address: string; hostPort: number; clientPort: number; debug: boolean }

const PARTS = 4
/** the most letters a name or a password has room for */
export const MOST_LETTERS = PARTS * 4
export const espNeeded = [1, 2, 3, 4].flatMap((n) => [`WIFI_SSID${n}`, `WIFI_PASSWORD${n}`]).concat('UART_BAUDRATE', 'WIFI_CHANNEL', 'WIFI_IPSTA', 'WIFI_GATEWAYSTA', 'WIFI_SUBNET_STA', 'WIFI_MODE')

const bytesOf = (value: number) => [0, 8, 16, 24].map((s) => (value >>> s) & 255)
const numberOf = (b: readonly number[]) => ((b[0]! | (b[1]! << 8) | (b[2]! << 16) | (b[3]! << 24)) >>> 0)
/** four letters in each, the first in the lowest byte */
export const textParts = (text: string): number[] => Array.from({ length: PARTS }, (_, i) => numberOf([0, 1, 2, 3].map((j) => text.charCodeAt(i * 4 + j) || 0)))
const address = (value: number) => bytesOf(value).join('.')
export const addressNumber = (text: string): number => numberOf(text.split('.').map(Number))

export function readEsp(p: ReadonlyMap<string, number>): EspState | undefined {
  if (!espNeeded.every((n) => p.has(n))) return undefined
  const n = (name: string) => p.get(name) ?? 0
  const text = (name: string) => [1, 2, 3, 4].flatMap((i) => bytesOf(n(name + i))).map((b) => String.fromCharCode(b)).join('').replace(/\0[^]*$/, '')
  return {
    ssid: text('WIFI_SSID'), password: text('WIFI_PASSWORD'), channel: n('WIFI_CHANNEL'), baud: n('UART_BAUDRATE'), join: n('WIFI_MODE') !== 0,
    ip: address(n('WIFI_IPSTA')), gateway: address(n('WIFI_GATEWAYSTA')), subnet: address(n('WIFI_SUBNET_STA')),
    address: address(n('WIFI_IPADDRESS')), hostPort: n('WIFI_UDP_HPORT'), clientPort: n('WIFI_UDP_CPORT'), debug: n('DEBUG_ENABLED') !== 0,
  }
}
/** Why these can't be written. TP Wrong. */
export function espError(s: EspSettings): string | undefined {
  const fits = (t: string) => /^[ -~]*$/.test(t) && t.length <= MOST_LETTERS
  const isAddress = (t: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(t) && t.split('.').every((n) => Number(n) < 256)
  if (!fits(s.ssid) || s.ssid.length === 0) return "The network's name has to be 1 to 16 letters and digits."
  if (!fits(s.password) || s.password.length < 8) return 'The password has to be 8 to 16 letters and digits.'
  if (![s.ip, s.subnet, s.gateway].every(isAddress)) return 'An address is four numbers, such as 192.168.4.2.'
  if (!Number.isInteger(s.channel) || !Number.isInteger(s.baud)) return 'The channel and the baud rate have to be numbers.'
  return undefined
}
export function espParams(s: EspSettings): [string, number][] {
  const split = (name: string, text: string) => textParts(text).map((v, i): [string, number] => [`${name}${i + 1}`, v])
  return [['WIFI_CHANNEL', s.channel], ['UART_BAUDRATE', s.baud], ...split('WIFI_SSID', s.ssid), ...split('WIFI_PASSWORD', s.password), ...split('WIFI_SSIDSTA', s.ssid), ...split('WIFI_PWDSTA', s.password),
    ['WIFI_IPSTA', addressNumber(s.ip)], ['WIFI_GATEWAYSTA', addressNumber(s.gateway)], ['WIFI_SUBNET_STA', addressNumber(s.subnet)], ['WIFI_MODE', s.join ? 1 : 0]]
}
