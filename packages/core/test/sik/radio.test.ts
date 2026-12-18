import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { identifyRadio, loadRadios, programRadio, resetRadios, saveRadios } from '../../src/sik/radio.ts'
import { SikSession } from '../../src/sik/session.ts'
import { formatSettingsFile, parseSettingsFile, plan } from '../../src/sik/settings.ts'
import { FakeRadio, ihex } from './fake-radio.ts'

const HM_TRP = 0x4e, RFD900X = 0x83
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] }) })
afterEach(() => { vi.useRealTimers() })
/** to the end, however long the radio's own pauses take */
async function run<T>(p: Promise<T>): Promise<T> {
  let over = false
  const done = p.finally(() => { over = true })
  done.catch(() => undefined)
  while (!over) await vi.advanceTimersByTimeAsync(50)
  return done
}
const pair = () => {
  const local = new FakeRadio(HM_TRP, 'SiK 1.9 on HM-TRP'), remote = new FakeRadio(HM_TRP, 'SiK 1.9 on HM-TRP')
  local.remote = remote
  return { local, remote }
}
const named = (n: string, text = '') => new TextEncoder().encode(`${n}${text}`.padEnd(400, '.'))

it('reads both radios, and leaves them passing on what they get', async () => {
  const { local } = pair()
  const r = await run(loadRadios(new SikSession(local.port())))
  expect(r.local).toMatchObject({ version: 'SiK 1.9 on HM-TRP', board: HM_TRP, boardText: 'HM-TRP, 915 MHz', key: '' })
  expect(r.local.settings.find((s) => s.name === 'NETID')).toMatchObject({ id: 'S3', value: 25 })
  expect(r.local.settings.find((s) => s.name === 'AIR_SPEED')!.choices).toEqual(expect.arrayContaining([expect.objectContaining({ value: 64 }), expect.objectContaining({ value: 250 })]))
  expect(r.remote?.settings.length).toBe(r.local.settings.length)
  expect(r.signal).toContain('RSSI: 210/205')
  expect(local.mode).toBe('transparent')
})
it('does without a remote radio, and says when there is no radio at all', async () => {
  const local = new FakeRadio(HM_TRP, 'SiK 1.9 on HM-TRP')
  expect((await run(loadRadios(new SikSession(local.port())))).remote).toBeUndefined()
  const other = new FakeRadio(HM_TRP, '')
  other.baud = 9600 // at another speed nothing is understood
  await expect(run(loadRadios(new SikSession(other.port())))).rejects.toThrow("The radio didn't answer")
})
it('writes only what changed, the remote first and the keys last, and says what was refused', async () => {
  const { local, remote } = pair()
  const r = await run(loadRadios(new SikSession(local.port())))
  local.commands.length = 0
  const l = plan(r.local.settings, { NETID: 30, ENCRYPTION_LEVEL: 1 }, 'AB'), f = plan(r.remote!.settings, { NETID: 30, ENCRYPTION_LEVEL: 1 }, 'AB')
  expect(l.errors).toEqual([])
  l.write.changes.push({ id: 'S4', name: 'TXPOWER', value: 30 })
  const saved = await run(saveRadios(new SikSession(local.port()), l.write, f.write))
  expect(saved).toEqual({ problems: ["The local radio didn't take the new TXPOWER."], local: ['NETID', 'ENCRYPTION_LEVEL'], remote: ['NETID', 'ENCRYPTION_LEVEL'] })
  const set = local.commands.filter((c) => c.includes('=') || /[WZ]$/.test(c))
  expect(set.slice(0, 2)).toEqual(['RTS3=30', 'RTS15=1'])
  expect(set.indexOf('RT&W')).toBeLessThan(set.indexOf('AT&W'))
  expect(set.findIndex((c) => c.startsWith('RT&E='))).toBeGreaterThan(set.indexOf('ATS3=30'))
  for (const x of [local, remote]) expect([x.regs.get('S3')!.value, x.key, x.saved, x.restarts]).toEqual([30, 'AB'.padEnd(32, '0'), 1, 1])
})
it('turns the pin of an R/C output round with it', async () => {
  const { local } = pair()
  local.regs.set('S16', { name: 'GPO1_1R/COUT', value: 0, range: '0..1' })
  const r = await run(loadRadios(new SikSession(local.port())))
  local.commands.length = 0
  await run(saveRadios(new SikSession(local.port()), plan(r.local.settings, { 'GPO1_1R/COUT': 1 }, '').write, undefined))
  expect(local.commands).toEqual(expect.arrayContaining(['ATS16=1', 'ATPO=1']))
})
it('changes nothing when the remote radio is gone', async () => {
  const { local } = pair()
  const r = await run(loadRadios(new SikSession(local.port())))
  local.remote = undefined
  const w = plan(r.local.settings, { NETID: 31 }, '').write
  await expect(run(saveRadios(new SikSession(local.port()), w, w))).rejects.toThrow('nothing was saved')
  expect(local.regs.get('S3')!.value).toBe(25)
})
it('puts both back to how they came', async () => {
  const { local, remote } = pair()
  local.regs.get('S3')!.value = remote.regs.get('S3')!.value = 99
  expect(await run(resetRadios(new SikSession(local.port())))).toEqual({ remote: true, problems: [] })
  expect([local.regs.get('S3')!.value, remote.regs.get('S3')!.value, local.saved, remote.saved]).toEqual([25, 25, 1, 1])
})
it('writes firmware to a SiK radio, reads it back, and can not be stopped once it is erased', async () => {
  const radio = new FakeRadio(HM_TRP, 'SiK 1.9 on HM-TRP'), data = named('HM-TRP'), stop = new AbortController()
  const told: number[] = []
  await run(programRadio(new SikSession(radio.port(stop.signal)), 'radio.ihx', new TextEncoder().encode(ihex(data)), (_t, percent) => {
    if (percent === undefined) return
    told.push(percent)
    stop.abort()
  }))
  expect(Uint8Array.from({ length: data.length }, (_, i) => radio.flash.get(0x400 + i)!)).toEqual(data)
  expect([told.at(-1), radio.mode]).toEqual([100, 'transparent'])
})
it('writes firmware again to a radio that is stuck in its bootloader', async () => {
  const radio = new FakeRadio(HM_TRP, '')
  radio.mode = 'bootloader'
  expect(await run(identifyRadio(new SikSession(radio.port())))).toEqual({ board: HM_TRP, dinio: false })
  await run(programRadio(new SikSession(radio.port()), 'radio.ihx', new TextEncoder().encode(ihex(named('HM-TRP')))))
  expect(radio.flash.size).toBe(400)
})
it("doesn't touch a radio with firmware that is for another, or damaged", async () => {
  const radio = new FakeRadio(HM_TRP, 'SiK 1.9 on HM-TRP')
  await expect(run(programRadio(new SikSession(radio.port()), 'a.ihx', new TextEncoder().encode(ihex(named('RFD900A')))))).rejects.toThrow("isn't firmware for this radio")
  await expect(run(programRadio(new SikSession(radio.port()), 'a.ihx', new TextEncoder().encode(ihex(named('HM-TRP')).replace('2E', '2F'))))).rejects.toThrow()
  expect(radio.erased).toBe(false)
})
it('writes firmware to an RFD900x by XMODEM, again where a block was damaged', async () => {
  const radio = new FakeRadio(RFD900X, 'RFD SiK 2.60 on RFD900x'), data = named('RFD900x')
  radio.noise = 2
  await run(programRadio(new SikSession(radio.port()), 'rfd900x.bin', data))
  expect(Uint8Array.from(radio.uploaded.slice(0, data.length))).toEqual(data)
  expect([radio.uploaded.length, radio.restarts, radio.mode]).toEqual([512, 1, 'transparent'])
})
it('keeps settings in a file', () => {
  const text = formatSettingsFile({ NETID: 25, AIR_SPEED: 64 })
  expect(text).toBe('AIR_SPEED = 64\r\nNETID = 25\r\n')
  expect([...parseSettingsFile(`${text}OTHER = 1\r\n; NETID = 3`, (n) => n !== 'OTHER')]).toEqual([['AIR_SPEED', '64'], ['NETID', '25']])
})
it('keeps a value that is in none of its lists, and one whose name has a "/" in a file', async () => {
  const { local } = pair()
  local.regs.get('S2')!.value = 77 // no air speed there is
  const r = await run(loadRadios(new SikSession(local.port())))
  const air = r.local.settings.find((s) => s.name === 'AIR_SPEED')!
  expect(air).toMatchObject({ value: 77, odd: true })
  expect(air.choices).toContainEqual({ value: 77 })
  expect(plan(r.local.settings, { AIR_SPEED: 77 }, '').write.changes).toEqual([])
  const text = formatSettingsFile({ 'GPO1_1R/COUT': 1, 'GPO1_3SBUSIN/OUT': 0 })
  expect([...parseSettingsFile(text, () => true)]).toEqual([['GPO1_1R/COUT', '1'], ['GPO1_3SBUSIN/OUT', '0']])
})
it('checks the frequencies and the key', () => {
  const s = [{ id: 'S8', name: 'MIN_FREQ', value: 915000, choices: [] }, { id: 'S9', name: 'MAX_FREQ', value: 928000, choices: [] }, { id: 'S15', name: 'ENCRYPTION_LEVEL', value: 1, choices: [{ value: 0, name: 'Off' }, { value: 1, name: '128b' }] }]
  expect(plan(s, { MIN_FREQ: 930000 }, 'XYZ').errors).toEqual(["MIN_FREQ can't be more than MAX_FREQ", 'The encryption key has to be up to 32 hex digits: 0 to 9 and A to F'])
})
