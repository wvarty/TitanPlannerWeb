import { describe, expect, it } from 'vitest'
import { osdPorts } from '../src/setup/pages/optional/osd-ports.ts'
import { channelsOf, giveWrites, ofOutput, outputsOf, relaysOf, slotText, which } from '../src/setup/pages/optional/slots.ts'
import type { Page } from '../src/shell/PagedScreen.tsx'

const params = (o: Record<string, number>) => new Map(Object.entries(o).map(([name, value]) => [name, { name, value, type: 9 }]))

describe('outputs, channels and relays: TP ConfigMount Slots', () => {
  const p = params({ SERVO10_FUNCTION: 7, SERVO2_FUNCTION: 0, SERVO9_FUNCTION: 7, SERVO9_MIN: 1100, RC9_OPTION: 213, RC10_OPTION: 0, RELAY1_FUNCTION: 4, CH7_OPT: 9, SERVO_RATE: 50 })
  const out = outputsOf(p.keys())
  it('are found and counted', () => {
    expect(out.names).toEqual(['SERVO2_FUNCTION', 'SERVO9_FUNCTION', 'SERVO10_FUNCTION'])
    expect([channelsOf(p.keys()).names, relaysOf(p.keys()).names]).toEqual([['CH7_OPT', 'RC9_OPTION', 'RC10_OPTION'], ['RELAY1_FUNCTION']])
    expect([which(p, out, 7), slotText(out, 'SERVO10_FUNCTION')]).toEqual(['SERVO9_FUNCTION', 'Output 10'])
    expect([ofOutput(p, out, 7, 'MIN'), ofOutput(p, out, 7, 'MAX'), ofOutput(p, out, 8, 'MIN')]).toEqual(['SERVO9_MIN', undefined, undefined])
  })
  it('only one has the function afterwards, and nothing is written for what is so already', () => {
    expect(giveWrites(p, out, 'SERVO2_FUNCTION', 7)).toEqual([{ name: 'SERVO9_FUNCTION', value: 0 }, { name: 'SERVO10_FUNCTION', value: 0 }, { name: 'SERVO2_FUNCTION', value: 7 }])
    expect(giveWrites(p, out, 'SERVO9_FUNCTION', 7)).toEqual([{ name: 'SERVO10_FUNCTION', value: 0 }])
    expect(giveWrites(p, out, undefined, 8)).toEqual([])
  })
})
it('an OSD needs 2 Hz of each stream; faster ones are left alone', () => {
  expect(osdPorts(params({ SR1_EXTRA1: 10, SR1_POSITION: 1, SR1_PARAMS: 0, SR0_EXTRA2: 2, SR10_RC_CHAN: 0, MAV2_EXTRA1: 0, SR1_ADSB: 0 }).values()))
    .toEqual([{ port: 'MAV2', slow: ['MAV2_EXTRA1'] }, { port: 'SR0', slow: [] }, { port: 'SR1', slow: ['SR1_POSITION'] }, { port: 'SR10', slow: ['SR10_RC_CHAN'] }])
})
it('no two pages of SETUP and CONFIG, which share one list, have the same id', () => {
  const found = import.meta.glob<{ pages: Page[] }>(['../src/setup/pages/**/*.page.ts', '../src/config/pages/**/*.page.ts'], { eager: true })
  const ids = Object.values(found).flatMap((m) => m.pages.map((p) => p.id))
  expect(ids.length).toBeGreaterThan(30)
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
})
