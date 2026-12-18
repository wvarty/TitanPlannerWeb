/** What is done with a pair of SiK or RFD radios: their settings read and written, and their firmware. TP Radio/Sikradio.cs. */
import { bandOf, boardKind, boardName, countryName, countryRegister, firmwareError, isCertified } from './boards.ts'
import { parseIntelHex } from './ihex.ts'
import { xmodemSend } from '../xmodem/xmodem.ts'
import { NO_ANSWER, parseCode, SikSession, withoutNode } from './session.ts'
import { firmwareVersion, readSettings, type RadioChanges, type Setting } from './settings.ts'
import { SikBootloader } from './uploader.ts'

export interface RadioState {
  /** its answer to ATI: "SiK 1.9 on HM-TRP" */
  version: string
  board?: number | undefined
  /** "HM-TRP, 915 MHz" */
  boardText: string
  /** it is locked to this country's rules */
  country?: string | undefined
  settings: Setting[]
  /** its encryption key; null when it can't have one */
  key: string | null
}
export interface RadioPair {
  local: RadioState
  /** undefined: it didn't answer */
  remote?: RadioState | undefined
  /** the local radio's answer to ATI7, how well they hear each other */
  signal: string
  /** to be told */
  notes: string[]
}
export type Say = (text: string, percent?: number) => void

async function country(s: SikSession, board: number | undefined, who: 'A' | 'R'): Promise<string | undefined> {
  const register = board === undefined ? undefined : countryRegister(board)
  if (register === undefined) return undefined
  const code = parseCode(await s.query(`${who}T+C${register}?`))
  return code === undefined ? undefined : countryName(code)
}
/** One line for each setting, asked for one by one; firmware that has no ATI10 is asked for all at once. TP UseATI10ToGetATI5QueryResponse. */
async function ranges(s: SikSession, who: 'A' | 'R'): Promise<string> {
  let all = ''
  for (let n = 0; n < 200; n++) {
    const line = await s.query(`${who}TI10:${n}`)
    if (line === '' || /error/i.test(line)) {
      all = ''
      break
    }
    if (/eof/i.test(line) || !line.includes('=')) break
    all += `${line}\r\n`
  }
  return all || s.queryLines(`${who}TI5?`)
}
async function keyOf(s: SikSession, who: 'A' | 'R'): Promise<string | null> {
  const key = withoutNode(await s.command(`${who}T&E?`))
  return /^[0-9a-f]*$/i.test(key) ? key : null
}

/** Reads both radios' settings. TP BUT_getcurrent_Click. */
export async function loadRadios(s: SikSession, say: Say = () => {}): Promise<RadioPair> {
  say('Connecting to the radio')
  if (!(await s.toCommands())) throw new Error(NO_ANSWER)
  await s.command('AT&T', { retry: false })

  say('Reading the local radio')
  const version = (await s.command('ATI')).trim()
  const band = (await s.command('ATI3')).trim()
  const frequency = parseCode(band) ?? 0
  // some of a network's radios only say their number from the second answer on
  const multipoint = version.startsWith('[') || band.startsWith('[')
  const board = parseCode(await s.command('ATI2'))
  if (version === '' || board === undefined) throw new Error("The radio's settings couldn't be read. It didn't say which radio it is.")
  const lock = await country(s, board, 'A')
  const key = multipoint ? null : await keyOf(s, 'A')
  const signal = (await s.command('ATI7')).trim()

  say("Reading the local radio's settings")
  const kind = { board, frequency, version, multipoint }
  const mine = readSettings(await s.command('ATI5', { lines: true }), await ranges(s, 'A'), kind)
  if (mine.settings.length === 0) throw new Error("The radio's settings couldn't be read. It didn't send any.")
  const mhz = bandOf(frequency)
  const local: RadioState = { version, board, boardText: boardName(board) + (mhz ? `, ${mhz} MHz` : ''), country: lock, settings: mine.settings, key }

  say('Looking for the remote radio')
  const notes: string[] = []
  let remote: RadioState | undefined
  const far = (await s.command('RTI')).trim()
  if (far.length >= 5 && !far.startsWith('ERROR')) {
    const farBoard = parseCode(await s.command('RTI2'))
    const farLock = await country(s, farBoard ?? board, 'R')
    const farKey = multipoint ? null : await keyOf(s, 'R')
    say("Reading the remote radio's settings")
    const same = firmwareVersion(version) === firmwareVersion(far)
    const its = readSettings(await s.command('RTI5', { lines: true }), await ranges(s, 'R'), { ...kind, board: farBoard ?? board, version: far }, same ? mine.parsed : undefined)
    if (!same && its.guessed && firmwareVersion(far) !== undefined)
      notes.push('The radios have different firmware, so some of the choices for the remote one may not be right. Put the same version on both.')
    remote = { version: far, board: farBoard, boardText: farBoard === undefined ? '' : boardName(farBoard), country: farLock, settings: its.settings, key: farKey }
  }
  await s.toTransparent()
  return { local, remote, signal, notes }
}

export interface Saved {
  /** what the radios didn't take */
  problems: string[]
  /** the names of the settings each took */
  local: string[]
  remote: string[]
}
/** pins that also have to be told which way they go */
const OUT = ['GPO1_1R_COUT', 'GPO1_3SBUSOUT']
const IN = ['GPI1_1R_CIN', 'GPO1_3SBUSIN']
const ok = (answer: string): boolean => answer.includes('OK')

async function writeChanges(s: SikSession, who: 'A' | 'R', w: RadioChanges, saved: Saved): Promise<void> {
  const taken = who === 'A' ? saved.local : saved.remote
  const which = who === 'A' ? 'local' : 'remote'
  for (const { id, name, value } of w.changes) {
    if (!ok(await s.command(`${who}T${id}=${value}`))) {
      saved.problems.push(`The ${which} radio didn't take the new ${name}.`)
      // both go on with the key they came with, so that they still hear each other
      if (who === 'R' && name === 'ENCRYPTION_LEVEL') await s.command(`AT${id}=${value}`)
      continue
    }
    taken.push(name)
    // the radio writes GPO1_1R/COUT
    const pin = name.replace('/', '_')
    const pins = OUT.includes(pin) ? (value === 1 ? 'TPO=1' : 'TPI=1') : IN.includes(pin) ? 'TPI=1' : undefined
    if (pins && !ok(await s.command(who + pins))) saved.problems.push(`The ${which} radio didn't set the pins for ${name}.`)
  }
}
/** Writes what changed, the remote radio first, and restarts both. TP BUT_savesettings_Click. */
export async function saveRadios(s: SikSession, local: RadioChanges, remote: RadioChanges | undefined, say: Say = () => {}): Promise<Saved> {
  say('Connecting to the radio')
  if (!(await s.toCommands())) throw new Error(NO_ANSWER)
  await s.command('AT&T', { retry: false })
  say('Writing the settings')
  const saved: Saved = { problems: [], local: [], remote: [] }
  if (remote) {
    // before anything is changed, is it still there?
    if ((await s.command('RTI5', { lines: true })) === '') throw new Error("The remote radio doesn't answer any more, so nothing was saved.")
    await writeChanges(s, 'R', remote, saved)
    await s.port.sleep(100)
  }
  await writeChanges(s, 'A', local, saved)
  // the keys last, and together, or one radio would lose the other in between
  if (remote?.key !== undefined && !ok(await s.command(`RT&E=${remote.key}`, { lines: true }))) saved.problems.push("The remote radio didn't take the encryption key.")
  if (local.key !== undefined && !ok(await s.command(`AT&E=${local.key}`, { lines: true }))) saved.problems.push("The local radio didn't take the encryption key.")
  if (remote) {
    if (!ok(await s.command('RT&W'))) saved.problems.push("The remote radio didn't save its settings.")
    say('Resetting the remote radio')
    await s.command('RTZ', { retry: false })
  }
  if (!ok(await s.command('AT&W'))) saved.problems.push("The local radio didn't save its settings.")
  say('Resetting the local radio')
  await s.command('ATZ', { retry: false })
  await s.restarted()
  return saved
}

/** Both radios as they came. TP BUT_resettodefault_Click. */
export async function resetRadios(s: SikSession, say: Say = () => {}): Promise<{ remote: boolean; problems: string[] }> {
  say('Connecting to the radio')
  if (!(await s.toCommands())) throw new Error(NO_ANSWER)
  await s.command('AT&T', { retry: false })
  const problems: string[] = []
  const reset = async (who: 'A' | 'R', which: string) => {
    await s.command(`${who}T&T`, { retry: false })
    if (!ok(await s.command(`${who}T&F`))) problems.push(`The ${which} radio didn't go back to its factory settings.`)
    else if (!ok(await s.command(`${who}T&W`))) problems.push(`The ${which} radio didn't save its factory settings.`)
    await s.command(`${who}TZ`, { retry: false })
  }
  const far = (await s.command('RTI')).trim()
  const remote = far.length >= 5 && !far.startsWith('ERROR')
  if (remote) {
    say('Resetting the remote radio')
    await reset('R', 'remote')
  }
  say('Resetting the local radio')
  await reset('A', 'local')
  await s.restarted()
  return { remote, problems }
}

/** Keeps the R/C signal as it is now for when the link is lost. TP SetPPMFailSafe. */
export async function setFailsafe(s: SikSession, remote: boolean, say: Say = () => {}): Promise<void> {
  say('Connecting to the radio')
  if (!(await s.toCommands())) throw new Error(NO_ANSWER)
  say('Writing the failsafe')
  const who = remote ? 'RT' : 'AT'
  if (!ok(await s.query(`${who}&R`))) throw new Error("The radio didn't take the failsafe.")
  if (!ok(await s.query(`${who}&W`))) throw new Error("The radio didn't save the failsafe.")
  await s.toTransparent()
}

export interface Signal { local: number; remote: number; localNoise: number; remoteNoise: number; rest: string }
/** "L/R RSSI: 210/205  L/R noise: 40/38 pkts: 0  txe=0 ..." */
export function parseSignal(line: string): Signal | undefined {
  const m = /RSSI:\s*(\d+)\/(\d+)\s+(?:L\/R )?noise:\s*(\d+)\/(\d+)\s*([^]*)/.exec(line)
  return m ? { local: Number(m[1]), remote: Number(m[2]), localNoise: Number(m[3]), remoteNoise: Number(m[4]), rest: m[5]!.replace(/\s+/g, ' ').trim() } : undefined
}
/** Has the radio say all the time how well the two hear each other, until `port.signal` aborts. TP SikRadio/Rssi.cs. */
export async function watchSignal(s: SikSession, got: (signal: Signal) => void): Promise<void> {
  const stop = s.port.signal
  if (!(await s.toCommands())) throw new Error(NO_ANSWER)
  let on = false
  for (let n = 0; n < 3 && !on; n++) on = (await s.query('AT&T=RSSI')).includes('RSSI')
  if (!on) throw new Error(/async/i.test(await s.command('ATI')) ? "This radio's firmware doesn't report the signal." : "The radio didn't start to report the signal.")
  try {
    for (let since = performance.now(); ;) {
      const line = await s.port.readLine(500)
      const signal = parseSignal(line)
      if (signal) {
        since = performance.now()
        got(signal)
      } else if (performance.now() - since > 10_000) throw new Error('The radio stopped reporting the signal.')
    }
  } finally {
    if (stop?.aborted) {
      // it goes on sending lines, so it is stopped even though the person has left
      s.port.signal = undefined
      await s.command('AT&T', { retry: false })
      await s.toTransparent()
    }
  }
}

/** Which radio is there, and what it needs to be given. */
export async function identifyRadio(s: SikSession, say: Say = () => {}): Promise<{ board: number; dinio: boolean }> {
  say('Looking for the radio')
  const found = await s.identify()
  if (!found) throw new Error(NO_ANSWER)
  return found
}

/** Writes a firmware file to the local radio. TP ProgramFirmware; SikRadio/RFD900.cs. Once the radio is erased it must not be stopped. */
export async function programRadio(s: SikSession, name: string, data: Uint8Array, say: Say = () => {}): Promise<void> {
  const { board, dinio } = await identifyRadio(s, say)
  const kind = boardKind(board)
  // all that can be wrong with the file is found before the radio is touched
  const image = kind === 'sik' ? parseIntelHex(new TextDecoder('latin1').decode(data)) : undefined
  const wrong = firmwareError(board, name, image ? image.blocks.map((b) => b.data) : [data], dinio)
  if (wrong) throw new Error(wrong)
  if (kind === 'xmodem' && !isCertified(data)) {
    if (!(await s.toCommands()))
      throw new Error("The radio can't say whether it is locked to a country, as it has no firmware that runs. Write certified firmware to it first.")
    const lock = await country(s, board, 'A')
    if (lock) throw new Error(`This radio is locked to the rules of ${lock}, and ${name} isn't certified for them. Nothing was written.`)
  }
  say('Making the radio ready for firmware')
  if (!(await s.toBootloader())) throw new Error("The radio didn't get ready for firmware. Nothing was written.")
  // from here on stopping it would leave a radio without firmware
  s.port.signal = undefined
  const progress = (done: number) => say('Writing the firmware', 100 * done)
  if (image) {
    const b = new SikBootloader(s.port)
    await b.program(image, progress)
    await s.restarted()
    return
  }
  const fast = kind === 'xmodem-fast' && (await faster(s))
  try {
    await s.port.write('\r')
    await s.port.sleep(100)
    s.port.discard()
    await s.port.write('UPLOAD\r')
    if ((await s.port.waitFor('Ready\r\n', 5000)).found < 0 || (await s.port.waitFor('C', 5000)).found < 0)
      throw new Error("The radio didn't ask for the firmware. Nothing was written.")
    await xmodemSend(s.port, data, progress)
    for (const text of ['\r\n', 'BOOTNEW\r\n']) {
      await s.port.sleep(100)
      await s.port.write(text)
    }
    await s.port.sleep(100)
  } finally {
    if (fast) await slower(s)
  }
  await s.restarted('init')
}
/** TP RFD900xuxRev2.SetHigherBaud */
async function faster(s: SikSession): Promise<boolean> {
  await s.port.write('BAUDHI\r\n')
  if ((await s.port.waitFor('OK', 500)).found < 0) return false
  await s.port.setBaud(1_200_000)
  return true
}
async function slower(s: SikSession): Promise<void> {
  await s.port.write('BAUDLO\r\n')
  await s.port.waitFor('OK', 500)
  await s.port.setBaud(57_600)
}
