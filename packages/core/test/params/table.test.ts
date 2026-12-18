import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MAV_PARAM_TYPE } from '../../src/mavlink/generated/enums.ts'
import { nameOfValue } from '../../src/params/choices.ts'
import { readParamFile } from '../../src/params/files.ts'
import { choicesOf, numberStep, packMetadata, ParamMetadata, parseMetaDataBackup, parsePdef, parsePx4, unpackMetadata, unprefixed, type MetaPack } from '../../src/params/metadata.ts'
import { ParamList, type Param } from '../../src/params/param.ts'
import { ParamTable } from '../../src/params/table.ts'

const pdef = (vehicle: string, body: string) => `<?xml version="1.0" encoding="utf-8"?>
<paramfile><vehicles><parameters name="${vehicle}">${body}</parameters></vehicles><libraries><parameters name="LIB">
<param humanName="Library one" name="LIB_A" documentation="Of a library" user="Standard"/></parameters></libraries></paramfile>`
const copter = pdef('ArduCopter', `
<param humanName="Trim &amp; more" name="ArduCopter:TRIM" documentation="From the vehicle's file" user="Advanced">
<field name="Range">0.5 100</field><field name="Units">deg</field><field name="Increment">0.5</field><field name="RebootRequired">True</field></param>
<param humanName="Mode" name="ArduCopter:MODE" documentation="d" user="Standard"><values><value code="0">Off, for now</value><value code="1">On</value></values></param>
<param humanName="Bits" name="ArduCopter:BITS" documentation="d"><field name="Bitmask">0:GPS, 1:Baro</field><field name="ReadOnly">True</field></param>
<param humanName="Again" name="ArduCopter:TRIM" documentation="Second"/>`)
const data = new URL('../../data/', import.meta.url)
const metadata = () => {
  const m = new ParamMetadata()
  m.setPdef('ArduCopter', copter)
  m.setPdef('SITL', pdef('SITL', '<param humanName="Sim" name="SITL:SIM_X" documentation="Simulated"/><param name="MODE"><field name="Units">sim</field></param>'))
  return m
}

describe('parameter metadata', () => {
  it('is read from ArduPilot\'s pdef files', () => {
    const m = metadata()
    expect(m.get('TRIM', 'ArduCopter2')).toEqual({
      name: 'TRIM', vehicle: 'ArduCopter2', humanName: 'Trim & more', description: 'From the vehicle\'s file', units: 'deg', range: { min: 0.5, max: 100 },
      rangeText: '0.5 100', increment: 0.5, values: undefined, bitmask: undefined, user: 'Advanced', rebootRequired: true, readOnly: false,
    })
    // a comma in a name is part of it
    expect(nameOfValue(choicesOf(m.get('MODE', 'ArduCopter2'))!, 0)).toBe('Off, for now')
    expect(m.get('BITS', 'ArduCopter2')).toMatchObject({ readOnly: true, bitmask: { areBits: true, all: [{ value: 0, name: 'GPS' }, { value: 1, name: 'Baro' }] } })
    expect(m.get('LIB_A', 'ArduCopter2')?.humanName).toBe('Library one')
  })
  it('falls back on SITL\'s and the copy that comes with the program, for each thing on its own', () => {
    const m = metadata()
    expect(m.get('SIM_X', 'ArduCopter2')?.description).toBe('Simulated')
    expect(m.get('MODE', 'ArduCopter2')?.units).toBe('sim')
    expect(m.get('NOPE', 'ArduCopter2')).toBeUndefined()
    m.setBackup('<Params><ArduCopter2><TRIM><Description>old</Description></TRIM><OLD><DisplayName>Old one</DisplayName><Values>0:No,1:Yes</Values></OLD></ArduCopter2></Params>')
    expect(m.get('TRIM', 'ArduCopter2')?.description).toBe('From the vehicle\'s file')
    expect(m.get('OLD', 'ArduCopter2')).toMatchObject({ humanName: 'Old one', values: { all: [{ value: 0, name: 'No' }, { value: 1, name: 'Yes' }] } })
    expect(m.get('OLD', 'ArduPlane')).toBeUndefined()
  })
  it('is all there in the files that come with the program', () => {
    const m = new ParamMetadata()
    m.setBackup(readFileSync(new URL('ParameterMetaDataBackup.xml', data), 'utf8'))
    m.setPx4(readFileSync(new URL('ParameterFactMetaData.xml', data), 'utf8'))
    expect(m.get('ACRO_OPTIONS', 'ArduCopter2')?.bitmask?.all).toEqual([{ value: 0, name: 'Air-mode' }, { value: 1, name: 'Rate Loop Only' }])
    for (const v of ['ArduPlane', 'ArduRover', 'ArduTracker']) expect(m.get('STAT_BOOTCNT', v), v).toMatchObject({ readOnly: true })
    expect(m.get('ACRO_EXPO', 'ArduSub')).toBeDefined()
    expect(m.get('CTL_DIR', 'PX4')).toMatchObject({ humanName: 'Reverse direction', range: { min: 0, max: 1 } })
  })
  it('is the same in the interface\'s own file, which tools/param-metadata writes from those', () => {
    const read = (path: string) => readFileSync(new URL(path, data), 'utf8')
    const pack = JSON.parse(read('../../ui/assets/param-metadata.json')) as MetaPack
    expect(pack).toEqual(packMetadata([...parseMetaDataBackup(read('ParameterMetaDataBackup.xml')), ['PX4', parsePx4(read('ParameterFactMetaData.xml'))],
      ['TitanLRS', unprefixed(parsePdef(read('TitanLRS.apm.pdef.xml')), 'TitanLRS')]]))
    const m = new ParamMetadata()
    m.setBackup(unpackMetadata(pack))
    expect(m.get('ACRO_OPTIONS', 'ArduCopter2')?.bitmask?.all).toHaveLength(2)
  })
  it('says how a number is stepped', () => {
    const m = metadata()
    expect(numberStep(m.get('TRIM', 'ArduCopter2'))).toEqual({ min: 0.5, max: 100, increment: 0.5, decimals: 1 })
    expect(numberStep({ ...m.get('TRIM', 'ArduCopter2')!, increment: undefined, range: { min: 0, max: 5 } })).toEqual({ min: 0, max: 5, increment: 0.001, decimals: 3 })
    expect(numberStep({ ...m.get('TRIM', 'ArduCopter2')!, range: { min: 0.001, max: 5 } })).toEqual({ min: 0.001, max: 5, increment: 0.5, decimals: 3 })
    expect(numberStep(m.get('MODE', 'ArduCopter2'))).toBeUndefined()
  })
})

const real = MAV_PARAM_TYPE.REAL32
const list = (...params: Partial<Param>[]) => {
  const l = new ParamList()
  for (const p of params) l.set({ name: '', value: 0, type: real, ...p })
  return l
}
const table = (favorites: string[] = []) => {
  const m = metadata()
  return new ParamTable(list({ name: 'TRIM', value: 5, defaultValue: 5 }, { name: 'MODE', value: 1, defaultValue: 0 }, { name: 'BITS', value: 1 },
    { name: 'RC1_REV', value: 1 }, { name: 'RC10_REV', value: 1 }, { name: 'RC2_REV', value: 1 }), (n) => m.get(n, 'ArduCopter2'), favorites)
}
const names = (t: ParamTable, f = {}) => t.rows(f).map((r) => r.name).join(' ')

describe('ParamTable', () => {
  it('lists by name, numbers by size, favorites first', () => {
    const t = table(['TRIM'])
    expect(names(t)).toBe('TRIM BITS MODE RC1_REV RC2_REV RC10_REV')
    t.setFavorite('TRIM', false)
    t.setFavorite('RC2_REV', true)
    expect(names(t)).toBe('RC2_REV BITS MODE RC1_REV RC10_REV TRIM')
    expect([...t.favorites]).toEqual(['RC2_REV'])
  })
  it('is searched in all that shows', () => {
    const t = table()
    expect(names(t, { search: 'rc*rev' })).toBe('RC1_REV RC2_REV RC10_REV')
    // a single letter changes nothing
    expect(names(t, { search: 'r' })).toBe('RC1_REV RC2_REV RC10_REV')
    expect(names(t, { search: 'vehicle\'s' })).toBe('TRIM')
    expect(names(t, { search: 'for now' })).toBe('MODE')
    expect(names(t, { search: '(', group: '' })).not.toBe('')
    expect(names(t, { search: '((' })).toBe('')
    expect(names(t, { search: '', group: 'RC10' })).toBe('RC10_REV')
    expect(names(t, { group: '' }).split(' ')).toHaveLength(6)
  })
  it('keeps changes until they are written', () => {
    const t = table()
    expect(t.setText('TRIM', '2*10')).toBe('ok')
    expect(t.row('TRIM')).toMatchObject({ text: '20', value: 20, state: 'changed', defaultText: '5' })
    expect(t.setText('TRIM', 'x')).toBe('not a number')
    expect(t.setText('TRIM', '200')).toBe('out of range')
    expect(t.setText('BITS', '2')).toBe('read-only')
    expect(t.row('TRIM')!.value).toBe(20)
    expect(t.setText('TRIM', '200', true)).toBe('ok')
    expect(t.setText('RC1_REV', '0')).toBe('ok')
    expect(t.changes).toEqual(new Map([['TRIM', 200], ['RC1_REV', -1]]))
    expect(names(t, { modified: true, search: 'nothing' })).toBe('RC1_REV TRIM')
    expect(names(t, { modified: false, nonDefault: true, search: '' })).toContain('TRIM')
    t.written('TRIM', false)
    expect(t.row('TRIM')!.state).toBe('failed')
    t.setText('TRIM', '5')
    expect(t.row('TRIM')!.state).toBe('same')
    t.revert()
    expect(t.changes.size).toBe(0)
    expect(names(t, { nonDefault: true })).toBe('BITS MODE RC1_REV RC2_REV RC10_REV')
  })
  it('drops a change once the vehicle has it, or has no such parameter', () => {
    const params = list({ name: 'A', value: 1 }, { name: 'B', value: 1 }, { name: 'GONE', value: 1 })
    const t = new ParamTable(params)
    for (const n of ['A', 'B', 'GONE']) t.set(n, 2)
    params.replaceAll([{ name: 'A', value: 2, type: real }, { name: 'B', value: 3, type: real }], 2)
    t.refreshed()
    expect(t.changes).toEqual(new Map([['B', 2]]))
    expect(t.row('A')!.state).toBe('same')
  })
  it('loads a file as TP\'s dialog says', () => {
    const file = readParamFile('TRIM,300\nMODE,0\nBITS,3\nNEW_ENABLE,1\nAHRS_TRIM_X,0.1\nRC1_REV,1')
    const load = (o = {}) => {
      const t = table()
      t.applyFile(t.sortFile(file), { skipCalibration: true, loadOutOfRange: true, writeMissing: true, byName: true, ...o })
      return { changes: Object.fromEntries(t.changes), byName: Object.fromEntries(t.writePlan.byName) }
    }
    expect(load()).toEqual({ changes: { MODE: 0, TRIM: 300 }, byName: { NEW_ENABLE: 1 } })
    expect(load({ skipCalibration: false, loadOutOfRange: false, writeMissing: false })).toEqual({ changes: { MODE: 0 }, byName: { AHRS_TRIM_X: 0.1 } })
    expect(load({ byName: false }).byName).toEqual({})
    const t = table()
    t.applyFile(t.sortFile(file))
    expect(Object.fromEntries(t.changes)).toEqual({ MODE: 0 })
  })
  it('writes enables first, then those by name, and the system ID last', () => {
    const t = new ParamTable(list({ name: 'SYSID_THISMAV', value: 1 }, { name: 'A' }, { name: 'Z_ENABLE' }))
    for (const n of ['SYSID_THISMAV', 'A', 'Z_ENABLE']) t.set(n, 7)
    expect(t.writePlan).toEqual({ first: [['Z_ENABLE', 7], ['A', 7]], byName: new Map(), systemIds: [['SYSID_THISMAV', 7]] })
    expect(t.needsReboot(['A'])).toBe(false)
    expect(table().needsReboot(['MODE', 'TRIM'])).toBe(true)
  })
  it('saves what it shows', () => {
    const t = new ParamTable(list({ name: 'B', value: 0.1 }, { name: 'A', value: 16777217, type: MAV_PARAM_TYPE.INT32 }))
    t.set('B', 0.25)
    expect(t.toFile()).toBe('A,16777217\r\nB,0.25\r\n')
  })
})

it('takes the values of another parameter where the file says so', () => {
  const files = parseMetaDataBackup('<Params><ArduCopter2><SERIAL1_PROTOCOL><Values>1:MAVLink1,2:MAVLink2</Values></SERIAL1_PROTOCOL><SERIAL2_PROTOCOL><CopyValuesFrom>SERIAL1_PROTOCOL</CopyValuesFrom></SERIAL2_PROTOCOL></ArduCopter2></Params>')
  expect(files.get('ArduCopter2')?.get('SERIAL2_PROTOCOL')?.values?.all.map((v) => v.name)).toEqual(['MAVLink1', 'MAVLink2'])
})
