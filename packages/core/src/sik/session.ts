/** A radio on a port, and what it is doing: passing bytes on, taking commands, or waiting for firmware. TP SikRadio/RFD900.cs TSession; Radio/Sikradio.cs doCommand. */
import { SikBoard } from './boards.ts'
import type { BytePort } from './port.ts'
import { Code, SikBootloader } from './uploader.ts'

export type Mode = 'init' | 'transparent' | 'at' | 'bootloader' | 'bootloader-x' | 'unknown'
const BOOTLOADER_BAUD = 115_200
const BOOTLOADER_X_BAUD = 57_600
const TIMEOUT = 1000

export const NO_ANSWER = "The radio didn't answer. Check the port and the speed, or unplug the radio and plug it in again."

/** A radio of a network puts its number before its answers: "[1] 25". */
export const withoutNode = (text: string): string => text.replace(/^\s*\[[^\]]*\](?=.)/, '').trim()

export class SikSession {
  readonly port: BytePort
  /** the speed the radio's own firmware was found at */
  readonly #baud: number
  mode: Mode = 'init'

  constructor(port: BytePort) {
    this.port = port
    this.#baud = port.baud
  }

  // ---- commands, in AT mode

  /** Sends one command and gives its answer, one line or all of them; "" when none comes. TP doCommand. */
  async command(cmd: string, o: { lines?: boolean; retry?: boolean } = {}): Promise<string> {
    const p = this.port
    for (let left = o.retry === false ? 0 : 1; ; left--) {
      p.discard()
      await p.write('\r\n')
      await p.readLine(TIMEOUT)
      await p.sleep(50)
      await p.write(`${cmd}\r\n`)
      const echo = await p.readLine(TIMEOUT)
      if (echo.includes(cmd)) {
        if (o.lines) return this.#lines(TIMEOUT)
        const line = await p.readLine(TIMEOUT)
        if (line !== '' || left <= 0) return line
      } else {
        p.discard()
        if (left <= 0) return ''
      }
    }
  }
  /** Everything, until nothing has come for `quiet` ms. */
  async #lines(quiet: number): Promise<string> {
    let all = ''
    for (;;) {
      const line = await this.port.readLine(quiet)
      if (line === '') return all
      all += line
    }
  }
  /** One command without a line before it, and its answer without the number of a network's radio. TP TATCClient.DoQuery. */
  async query(cmd: string): Promise<string> {
    const p = this.port
    p.discard()
    await p.write(`${cmd}\r\n`)
    if (!(await p.waitFor(`${cmd}\r\n`, TIMEOUT)).text.endsWith(`${cmd}\r\n`)) return ''
    return withoutNode((await p.waitFor('\r\n', TIMEOUT)).text)
  }
  async queryLines(cmd: string): Promise<string> {
    const p = this.port
    p.discard()
    await p.write(`${cmd}\r\n`)
    if ((await p.waitFor(`${cmd}\r\n`, TIMEOUT)).found < 0) return ''
    const first = await p.readLine(TIMEOUT)
    return first === '' ? '' : first + (await this.#lines(500))
  }

  // ---- modes

  /** TP IsInBootloaderXMode: the speed stays at the bootloader's when it is. */
  async #isBootloaderX(): Promise<boolean> {
    const p = this.port
    const before = p.baud
    await p.setBaud(BOOTLOADER_X_BAUD)
    await p.sleep(200)
    // it finds the speed by this letter
    await p.write('U')
    await p.sleep(200)
    await p.write('\r\n')
    await p.sleep(200)
    p.discard()
    await p.write('CHIPID\r\n')
    if ((await p.waitFor('RFD', 200)).found === 0) return true
    await p.setBaud(before)
    return false
  }
  async #isBootloader(): Promise<boolean> {
    const p = this.port
    await p.setBaud(BOOTLOADER_BAUD)
    await p.sleep(100)
    await p.write(Uint8Array.of(Code.EOC))
    await p.sleep(100)
    p.discard()
    await p.write(Uint8Array.of(Code.GET_SYNC, Code.EOC))
    if ((await p.read(2000)) === Code.INSYNC && (await p.read(2000)) === Code.OK) return true
    await p.setBaud(this.#baud)
    return false
  }
  /** "+++" with a second of silence before and after it. */
  async #escape(wait: number): Promise<boolean> {
    await this.port.sleep(1500)
    this.port.discard()
    await this.port.write('+++')
    return (await this.port.waitFor('OK\r\n', wait)).found === 0
  }
  async #find(): Promise<Mode> {
    const p = this.port
    if (await this.#isBootloaderX()) return 'bootloader-x'
    p.discard()
    await p.write('\r\n')
    await p.sleep(100)
    await p.write('ATI\r\n')
    // TP knows only RFDesign's radios by their answer; the others say "SiK 1.9 on HM-TRP"
    if ((await p.waitFor(['RFD', 'SiK'], 400)).found >= 0) {
      await p.sleep(100)
      return 'at'
    }
    if ((await this.#escape(1500)) || (await this.#escape(1500))) return 'at'
    if (await this.#isBootloaderX()) return 'bootloader-x'
    return (await this.#isBootloader()) ? 'bootloader' : 'unknown'
  }
  async find(): Promise<Mode> {
    if (this.mode === 'init' || this.mode === 'unknown') this.mode = await this.#find()
    return this.mode
  }

  async toCommands(): Promise<boolean> {
    for (let n = 0; n < 3; n++) {
      switch (await this.find()) {
        case 'at': return true
        case 'transparent':
          this.mode = (await this.#escape(3000)) ? 'at' : 'init'
          break
        // firmware that can be started is
        case 'bootloader':
          await this.port.write(Uint8Array.of(Code.REBOOT))
          await this.#started()
          break
        case 'bootloader-x':
          await this.port.sleep(100)
          await this.port.write('\r\n')
          await this.port.sleep(100)
          await this.port.write('RESET\r\n')
          await this.#started()
          break
        default: return false
      }
    }
    return false
  }
  async #started(): Promise<void> {
    await this.port.sleep(100)
    await this.port.setBaud(this.#baud)
    this.mode = 'init'
  }
  /** Back to passing on what it gets. */
  async toTransparent(): Promise<void> {
    if (this.mode !== 'at') return
    await this.port.write('\r\n')
    await this.port.sleep(100)
    await this.port.write('ATO\r\n')
    await this.port.sleep(200)
    this.mode = 'transparent'
  }
  /** After ATZ, or firmware, the radio starts anew at its own speed. */
  async restarted(mode: Mode = 'transparent'): Promise<void> {
    await this.port.setBaud(this.#baud)
    this.mode = mode
  }
  /** Makes the radio wait for firmware. */
  async toBootloader(): Promise<'bootloader' | 'bootloader-x' | undefined> {
    const found = await this.find()
    if (found === 'bootloader' || found === 'bootloader-x') return found
    if (!(await this.toCommands())) return undefined
    await this.port.write('\r\n')
    await this.port.sleep(100)
    await this.port.write('AT&UPDATE\r\n')
    await this.port.sleep(100)
    this.mode = (await this.#isBootloaderX()) ? 'bootloader-x' : (await this.#isBootloader()) ? 'bootloader' : 'unknown'
    return this.mode === 'unknown' ? undefined : (this.mode as 'bootloader' | 'bootloader-x')
  }

  /** Which radio it is, whatever it is doing. TP GetModemObject, which knows only RFDesign's. */
  async identify(): Promise<{ board: number; dinio: boolean } | undefined> {
    const mode = await this.find()
    if (mode === 'bootloader') {
      const b = new SikBootloader(this.port)
      await b.sync()
      return { board: (await b.device()).board, dinio: false }
    }
    if (mode === 'bootloader-x') {
      const p = this.port
      await p.write('\r\n')
      await p.sleep(200)
      p.discard()
      await p.write('CHIPID\r\n')
      const { found } = await p.waitFor(['RFD900xSub:1', 'RFD900uxSub:1', 'RFD900xSub:2', 'RFD900uxSub:2'], 200)
      const board = [SikBoard.RFD900X, SikBoard.RFD900UX, SikBoard.RFD900X2, SikBoard.RFD900UX2][found]
      return board === undefined ? undefined : { board, dinio: false }
    }
    if (!(await this.toCommands())) return undefined
    const board = parseCode(await this.command('ATI2'))
    return board === undefined ? undefined : { board, dinio: (await this.command('ATI')).includes('DINIO') }
  }
}

/** "78", "0x4E" or, from a network's radio, "[1] 78". */
export function parseCode(text: string): number | undefined {
  const m = /^(?:0x([0-9a-f]+)|(\d+))$/i.exec(withoutNode(text))
  return !m ? undefined : m[1] !== undefined ? parseInt(m[1], 16) : Number(m[2])
}
