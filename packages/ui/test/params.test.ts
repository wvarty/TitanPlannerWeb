import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ParamMetadata, unpackMetadata, type MetaPack, type ParamMeta } from '@tgcs/core/params/metadata.ts'
import { formatFavorites, parseFavorites } from '../src/params/favorites.ts'
import { optionsOf, suggestNames, withLinks } from '../src/params/format.ts'
import { writeReport, type Written } from '../src/params/report.ts'
import { OpenTable } from '../src/params/tables.ts'

const meta = (name: string, more: Partial<ParamMeta> = {}): ParamMeta => ({
  name, vehicle: 'ArduCopter2', humanName: `About ${name}`, description: '', units: '', range: undefined, rangeText: '', increment: undefined, values: undefined, bitmask: undefined,
  user: 'Standard', rebootRequired: false, readOnly: false, ...more,
})
const p = (name: string, value: number) => ({ name, value, type: 9 as const, index: 0 })
const map = (...list: ReturnType<typeof p>[]) => new Map(list.map((x) => [x.name, x]))

describe('favorites', () => {
  it('are kept as TP keeps a list, and the last one can go', () => {
    expect([...parseFavorites('BATT_CAPACITY;RTL_ALT;')]).toEqual(['BATT_CAPACITY', 'RTL_ALT'])
    expect(formatFavorites(['A', 'B', 'A'])).toBe('A;B')
    expect(parseFavorites(formatFavorites([])).size).toBe(0)
  })
})

describe('the table\'s texts', () => {
  it('suggests names that start with what is typed, and not the one that is there', () => {
    const names = ['RTL_ALT', 'BATT_LOW', 'RTL_ALT_FINAL', 'WP_RTL']
    expect(suggestNames(names, 'rtl')).toEqual(['RTL_ALT', 'RTL_ALT_FINAL'])
    expect(suggestNames(names, 'BATT_LOW')).toEqual([])
    expect(suggestNames(names, ' ')).toEqual([])
  })
  it('finds web addresses in a description', () => {
    expect(withLinks('See https://ardupilot.org/copter. Then (http://a.b/c) it.')).toEqual(['See ', 'https://ardupilot.org/copter', '. Then (', 'http://a.b/c', ') it.'])
    expect(withLinks('none')).toEqual(['none'])
  })
  it('shows a range, an option\'s name, and how many bits are set', () => {
    expect(optionsOf(meta('A', { range: { min: 10, max: 500 } }), 1)).toEqual({ now: '', all: '10 to 500' })
    const docs = new ParamMetadata()
    docs.setBackup(unpackMetadata(JSON.parse(readFileSync(new URL('../assets/param-metadata.json', import.meta.url), 'utf8')) as MetaPack))
    expect(optionsOf(docs.get('BATT_MONITOR', 'ArduCopter2'), 4)).toMatchObject({ now: 'Analog Voltage and Current' })
    expect(optionsOf(docs.get('ACRO_OPTIONS', 'ArduCopter2'), 1).all).toBe('Bitmask, 1 of 2 set')
  })
})

describe('TitanLRS', () => {
  const docs = new ParamMetadata()
  docs.setBackup(unpackMetadata(JSON.parse(readFileSync(new URL('../assets/param-metadata.json', import.meta.url), 'utf8')) as MetaPack))
  it('has what its TX and receiver say of their parameters, as TP\'s fork has it (TitanLRS.apm.pdef.xml)', () => {
    const tlrs = (name: string) => docs.get(name, 'TitanLRS')
    expect(['TX_PKT_RATE', 'TX_PKT_HZ', 'TX_TLM_RATIO', 'TX_SWITCH_MODE', 'TX_ANT_MODE', 'TX_LINK_MODE', 'TX_POWER', 'TX_DYN_POWER', 'TX_FAN_THRESH', 'TX_BP_TLM',
      'TX_GCSOVR_ENABLE', 'TX_GCSOVR_CH', 'TX_GCSOVR_MASK', 'TX_VEH_SYSID', 'RX_PROTOCOL', 'RX_PROTOCOL2', 'RX_TLM_POWER', 'RX_ANT_MODE', 'RX_TGT_SYSID',
      'RX_SRC_SYSID', 'RX_MODEL_ID'].filter((n) => !tlrs(n)?.description)).toEqual([])
    expect(tlrs('TX_PKT_RATE')).toMatchObject({ humanName: 'Packet rate', user: 'Standard' })
    expect(optionsOf(tlrs('TX_PKT_RATE'), 101).now).toBe('150Hz (X-Band)')
    expect(tlrs('TX_PKT_HZ')).toMatchObject({ units: 'Hz', readOnly: true })
    expect(tlrs('TX_POWER')).toMatchObject({ units: 'mW' })
    expect(optionsOf(tlrs('TX_GCSOVR_MASK'), 0b1000_0000_0000_0011)).toEqual({ now: 'CH1, CH2, CH16', all: 'Bitmask, 3 of 16 set' })
    expect(tlrs('RX_TGT_SYSID')?.range).toEqual({ min: 1, max: 255 })
    expect(tlrs('RX_MODEL_ID')?.readOnly).toBe(true)
    // only a TitanLRS component's: an autopilot's TX_POWER, were there one, would not be TitanLRS's
    expect(docs.get('TX_GCSOVR_MASK', 'ArduCopter2')).toBeUndefined()
  })
})

describe('what is said after writing', () => {
  const nothing: Written = { failed: [], kept: [], byName: undefined, canceled: false, reboot: false, armed: false, countChanged: false }
  it('is nothing when everything was taken', () => {
    expect(writeReport(nothing)).toBeUndefined()
  })
  it('lists what failed and what the vehicle changed', () => {
    const r = writeReport({ ...nothing, failed: [{ name: 'A', value: 1, error: 'Timeout' }], kept: [{ name: 'B', value: 500, now: 127 }] })!
    expect(r.sections.map((s) => [s.title, s.rows, s.note])).toEqual([['Not written', [['A', '1']], 'No answer from the vehicle.'], ['The vehicle made it another value', [['B', '500', '127']], undefined]])
    expect(r.offerReboot).toBe(false)
  })
  it('offers a reboot where one is needed, and not in flight', () => {
    expect(writeReport({ ...nothing, reboot: true })).toMatchObject({ message: 'Reboot to apply some of the changes.', offerReboot: true })
    expect(writeReport({ ...nothing, reboot: true, armed: true })!.offerReboot).toBe(false)
  })
})

describe('a table kept while its page is closed', () => {
  it('keeps changes over a refresh, but not one the vehicle has by now', () => {
    const t = new OpenTable()
    t.setParams(map(p('A', 1), p('B', 2)))
    t.table.setText('A', '5')
    t.table.setText('B', '7')
    t.setParams(map(p('A', 5), p('B', 2)))
    expect([...t.table.changes.keys()]).toEqual(['B'])
    expect(t.table.row('B')).toMatchObject({ text: '7', state: 'changed' })
  })
  it('follows the favorites', () => {
    const t = new OpenTable()
    t.setParams(map(p('A', 1), p('B', 2)))
    t.setFavorites(new Set(['B']))
    expect(t.table.rows().map((r) => r.name)).toEqual(['B', 'A'])
    t.setFavorites(new Set())
    expect(t.table.row('B')!.favorite).toBe(false)
  })
})
