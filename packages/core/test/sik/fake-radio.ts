/** A radio on a port, from ArduPilot/SiK's Firmware/radio/at.c and Firmware/bootloader, and TP's SikRadio/RFD900.cs for RFDesign's own bootloader. */
import { BytePort } from '../../src/sik/port.ts'
import { crc16 } from '../../src/xmodem/xmodem.ts'

export interface Register { name: string; value: number; range: string; options?: string }
export const registers = (): Map<string, Register> => new Map(Object.entries({
  S0: { name: 'FORMAT', value: 25, range: '' }, S1: { name: 'SERIAL_SPEED', value: 57, range: '1..1000', options: '1,2,4,9,19,38,57,115,230,' },
  S2: { name: 'AIR_SPEED', value: 64, range: '4..250', options: '4,64,125,250,' }, S3: { name: 'NETID', value: 25, range: '0..65535' }, S4: { name: 'TXPOWER', value: 20, range: '0..20' },
  S5: { name: 'ECC', value: 1, range: '0..1' }, S15: { name: 'ENCRYPTION_LEVEL', value: 0, range: '0..1', options: 'Off,128b,' },
}))
const ascii = (t: string) => Uint8Array.from(t, (c) => c.charCodeAt(0))
export class FakeRadio {
  mode: 'transparent' | 'at' | 'bootloader' | 'bootloader-x' | 'xmodem' = 'transparent'
  readonly regs = registers()
  key = ''
  baud = 57600
  portBaud = 57600
  saved = 0
  restarts = 0
  readonly commands: string[] = []
  readonly flash = new Map<number, number>()
  uploaded: number[] = []
  /** it doesn't take this block the first time */
  noise: number | undefined
  erased = false
  remote: FakeRadio | undefined
  board: number
  version: string
  out: (b: Uint8Array) => void = () => undefined
  #buffer: number[] = []
  #address = 0
  constructor(board: number, version: string) {
    this.board = board
    this.version = version
  }
  port(signal?: AbortSignal): BytePort {
    const raw = { label: 'fake', baud: this.portBaud, write: (d: Uint8Array) => { this.take(d) }, setBaud: async (b: number) => { raw.baud = this.portBaud = b }, close: async () => undefined }
    const port = new BytePort(raw, signal)
    this.out = (b) => setTimeout(() => port.received(b), 1)
    return port
  }
  say(text: string) { this.out(ascii(text)) }
  take(d: Uint8Array) {
    const speed = this.mode === 'bootloader' ? 115200 : this.baud
    if (this.portBaud !== speed) return
    for (const b of d) {
      this.#buffer.push(b)
      if (this.mode === 'bootloader') this.#boot()
      else if (this.mode === 'xmodem') this.#xmodem()
      else if (this.mode === 'transparent') {
        if (String.fromCharCode(...this.#buffer.slice(-3)) === '+++') this.#enter('at', 'OK\r\n')
      } else {
        this.out(Uint8Array.of(b))
        const end = this.mode === 'at' ? 10 : 13
        if (b !== end) continue
        const line = String.fromCharCode(...this.#buffer).trim()
        this.#buffer = []
        if (line === '') continue
        if (this.mode === 'at') this.say(this.answer(line))
        else this.#bootX(line)
      }
    }
  }
  #enter(mode: FakeRadio['mode'], text = '') {
    this.mode = mode
    this.#buffer = []
    if (text) this.say(text)
  }
  answer(cmd: string): string {
    this.commands.push(cmd)
    if (cmd.startsWith('RT')) return this.remote ? this.remote.answer(`AT${cmd.slice(2)}`) : ''
    const set = /^AT(S\d+)=(\d+)$/.exec(cmd), key = /^AT&E=(\w+)$/.exec(cmd)
    if (set) {
      const r = this.regs.get(set[1]!)
      if (!r || (r.name === 'TXPOWER' && Number(set[2]) > 20)) return 'ERROR\r\n'
      r.value = Number(set[2])
      return 'OK\r\n'
    }
    if (key) {
      this.key = key[1]!
      return 'OK\r\n'
    }
    const list = (ranges: boolean) => [...this.regs].map(([id, r]) => `${id}:${r.name}${ranges && r.range ? `(N)[${r.range}]` : ''}=${r.value}${ranges && r.options ? `{${r.options}}` : ''}\r\n`).join('')
    switch (cmd) {
      case 'ATI': return `${this.version}\r\n`
      case 'ATI2': return `${this.board}\r\n`
      case 'ATI3': return '145\r\n' // 0x91, 915 MHz
      case 'ATI5': return list(false)
      case 'ATI5?': return list(true)
      case 'ATI7': return 'L/R RSSI: 210/205  L/R noise: 40/38 pkts: 9  txe=0 rxe=0 stx=0 srx=0 ecc=0/0 temp=30 dco=0\r\n'
      case 'AT&E?': return `${this.key}\r\n`
      case 'AT&T': case 'AT': return 'OK\r\n'
      case 'AT&F': this.regs.clear(); registers().forEach((r, id) => this.regs.set(id, r)); return 'OK\r\n'
      case 'AT&W': this.saved++; return 'OK\r\n'
      case 'ATZ': case 'ATO': this.restarts += cmd === 'ATZ' ? 1 : 0; this.mode = 'transparent'; return ''
      case 'AT&UPDATE': this.#enter(this.board === 0x83 ? 'bootloader-x' : 'bootloader'); return ''
      default: return 'ERROR\r\n'
    }
  }
  /** Firmware/bootloader/bootloader.c: each command ends with EOC and is answered INSYNC, OK. */
  #boot() {
    const b = this.#buffer, ok = (...d: number[]) => { this.out(Uint8Array.of(...d, 0x12, 0x10)); this.#buffer = [] }
    const size = ({ 0x21: 2, 0x22: 2, 0x23: 2, 0x24: 4, 0x27: 3 + (b[1] ?? 0), 0x28: 3, 0x30: 1 } as Record<number, number>)[b[0]!]
    if (size === undefined) this.#buffer = []
    else if (b.length >= size) {
      if (b[0] !== 0x30 && b.at(-1) !== 0x20) throw new Error('A command without its end')
      switch (b[0]) {
        case 0x22: return ok(this.board, 0x91)
        case 0x23: this.erased = true; this.flash.clear(); return ok()
        case 0x24: this.#address = b[1]! | (b[2]! << 8); return ok()
        case 0x27: for (const v of b.slice(2, -1)) this.flash.set(this.#address++, v); return ok()
        case 0x28: return ok(...Array.from({ length: b[1]! }, () => this.flash.get(this.#address++) ?? 255))
        case 0x30: this.restarts++; return this.#enter('transparent')
        default: return ok()
      }
    }
  }
  #bootX(line: string) {
    if (/CHIPID$/.test(line)) this.say('\r\nRFD900xSub:1\r\n')
    else if (/UPLOAD$/.test(line)) this.#enter('xmodem', 'Ready\r\nC')
    else if (/BOOTNEW$|RESET$/.test(line)) {
      this.restarts++
      this.#enter('transparent')
    }
  }
  #xmodem() {
    const b = this.#buffer
    if (b[0] === 4) {
      this.out(Uint8Array.of(6))
      return this.#enter('bootloader-x')
    }
    if (b.length < 133) return
    const data = Uint8Array.from(b.slice(3, 131)), n = this.uploaded.length / 128 + 1
    this.#buffer = []
    if (b[0] !== 1 || b[1] !== (n & 255) || b[2] !== 255 - (n & 255) || crc16(data) !== ((b[131]! << 8) | b[132]!) || n === this.noise) {
      this.noise = undefined
      return this.out(Uint8Array.of(21))
    }
    this.erased = true
    this.uploaded.push(...data)
    this.out(Uint8Array.of(6))
  }
}
/** Intel HEX, 16 bytes a line */
export function ihex(data: Uint8Array, start = 0x400): string {
  const line = (bytes: number[]) => `:${[...bytes, -bytes.reduce((a, x) => a + x, 0) & 255].map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join('')}`
  const lines: string[] = []
  for (let i = 0; i < data.length; i += 16) {
    const part = [...data.subarray(i, i + 16)], at = start + i
    lines.push(line([part.length, at >> 8, at & 255, 0, ...part]))
  }
  return [...lines, ':00000001FF', ''].join('\n')
}
