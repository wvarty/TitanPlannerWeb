import { describe, expect, it } from 'vitest'
import type { ParamMeta } from '../../src/params/metadata.ts'
import { captionOf } from '../../src/osd/captions.ts'
import { ANALOG, DIGITAL, isDigital, onScreen, osdConfig, pasteLayout, screenGrid, screenInUse, slotOf } from '../../src/osd/config.ts'
import { describeOsd, osdStep, osdWithin, showsWhat, words } from '../../src/osd/describe.ts'

const item = (screen: number, name: string, more: string[] = []) => ['EN', 'X', 'Y', ...more].map((s) => `OSD${screen}_${name}_${s}`)
const NAMES = ['OSD_TYPE', 'OSD_UNITS', 'OSD1_ENABLE', 'OSD1_CHAN_MIN', 'OSD1_TXT_RES', ...item(1, 'BAT_VOLT'), ...item(1, 'ALTITUDE'), ...item(2, 'ALTITUDE'), 'OSD2_ENABLE',
  'OSD5_ENABLE', 'OSD5_SAVE_X', 'OSD5_SAVE_Y', ...item(5, 'PARAM1', ['KEY', 'MIN', 'TYPE']), 'RC7_OPTION']
const meta = (o: Partial<ParamMeta>): ParamMeta => ({
  name: 'X', vehicle: 'ArduPlane', humanName: '', description: '', units: '', rangeText: '', range: undefined, increment: undefined, values: undefined, bitmask: undefined, user: '', rebootRequired: false, readOnly: false, ...o,
})

describe('osdConfig, TP ConfigFactory', () => {
  const config = osdConfig(NAMES)
  it('splits settings, screens and items', () => {
    expect(config.options).toEqual(['OSD_TYPE', 'OSD_UNITS'])
    expect(config.screens.map((s) => [s.name, s.options, s.items.map((i) => i.name)])).toEqual([
      ['Screen 1', ['OSD1_ENABLE', 'OSD1_CHAN_MIN', 'OSD1_TXT_RES'], ['ALTITUDE', 'BAT_VOLT']],
      ['Screen 2', ['OSD2_ENABLE'], ['ALTITUDE']],
      ['Screen 5', ['OSD5_ENABLE', 'OSD5_SAVE_X', 'OSD5_SAVE_Y'], ['PARAM1']],
    ])
  })
  it("has an item's other settings after its place", () => {
    expect(config.screens[2]!.items[0]!.options).toEqual(['OSD5_PARAM1_EN', 'OSD5_PARAM1_X', 'OSD5_PARAM1_Y', 'OSD5_PARAM1_KEY', 'OSD5_PARAM1_MIN', 'OSD5_PARAM1_TYPE'])
    expect(slotOf(config.screens[2]!.items[0]!)).toEqual({ screen: 5, index: 1 })
    expect(slotOf(config.screens[0]!.items[0]!)).toBeUndefined()
  })
  it('knows a screen in use, and a digital one', () => {
    const [one, two] = config.screens
    const value = (n: string) => ({ OSD1_ENABLE: 1, OSD2_ENABLE: 0, OSD1_TXT_RES: 1 })[n]
    expect([screenInUse(one!, value), screenInUse(two!, value), isDigital(one!, value), isDigital(two!, value)]).toEqual([true, false, true, false])
  })
  it('pastes a layout on the items of the same name', () => {
    const [one, two] = config.screens
    const value = (n: string) => ({ OSD1_ALTITUDE_EN: 1, OSD1_ALTITUDE_X: 23, OSD1_ALTITUDE_Y: 8, OSD1_BAT_VOLT_EN: 1 })[n]
    expect(pasteLayout(one!, two!, value)).toEqual([['OSD2_ALTITUDE_EN', 1], ['OSD2_ALTITUDE_X', 23], ['OSD2_ALTITUDE_Y', 8]])
    expect(pasteLayout(one!, one!, value)).toEqual([])
  })
  it('keeps a dragged item on the screen', () => {
    expect(onScreen(-3, 99, ANALOG)).toEqual({ x: 0, y: 15 })
    expect(onScreen(59.2, 21, DIGITAL)).toEqual({ x: 59, y: 21 })
  })
  it('a screen is as fine as its setting says: by the name of its choice, else by its value, else analog', () => {
    const screen = (...options: string[]) => ({ number: 1, name: 'Screen 1', options, items: [] })
    const value = (v: number) => () => v
    // TP OsdScreenView.cs Grid
    expect(screenGrid(screen('OSD1_ENABLE'), value(3))).toBe(ANALOG)
    expect([0, 1, 2, 3, 9].map((v) => screenGrid(screen('OSD1_TXT_RES'), value(v)))).toEqual([ANALOG, { columns: 50, rows: 18 }, DIGITAL, { columns: 53, rows: 20 }, ANALOG])
    expect(screenGrid(screen('OSD1_TXT_RES'), value(1), [{ value: 1, name: '72 x 30' }])).toEqual({ columns: 72, rows: 30 })
    expect(screenGrid(screen('OSD1_TXT_RES'), value(2), [{ value: 1, name: '50x18' }, { value: 2, name: 'HD' }])).toBe(DIGITAL)
  })
})

describe('captionOf', () => {
  const [one, , five] = osdConfig([...NAMES, ...item(1, 'WEATHER')]).screens
  const of = (name: string) => one!.items.find((i) => i.name === name)!
  it('writes the point with the digits beside it', () => {
    const { text, offset } = captionOf(of('BAT_VOLT'), false)
    expect([...text].map((c) => c.charCodeAt(0))).toEqual([0x91, 0x31, 193, 216, 0x06])
    expect(offset).toBe(0)
    expect(captionOf(of('ALTITUDE'), false).offset).toBe(-2)
  })
  it('has the name of one it has no text for, and of all when asked', () => {
    expect(captionOf(of('WEATHER'), false).text).toBe('WEATHER')
    expect(captionOf(of('BAT_VOLT'), true)).toEqual({ text: 'BAT_VOLT', offset: 0 })
  })
  it('has the parameter of a slot', () => {
    const slot = five!.items[0]!
    expect(captionOf(slot, false).text).toBe('PARAM1')
    expect(captionOf(slot, false, new Map([['5/1', '']])).text).toBe('PARAM1 (NOT SET)')
    expect(captionOf(slot, false, new Map([['5/1', 'RLL_RATE_P']])).text).toBe('RLL_RATE_P')
  })
})

describe('describeOsd, TP OsdParameter', () => {
  it('names them in words', () => {
    expect(words('Display Units')).toBe('Display units')
    expect(words('UseDecimalPack')).toBe('Use decimal pack')
    expect(words('RSSI warn level')).toBe('RSSI warn level')
    expect(describeOsd('OSD1_ENABLE', meta({ humanName: 'Enable screen' }))).toMatchObject({ name: 'Use this screen', kind: 'tick' })
    expect(describeOsd('OSD1_ALTITUDE_X', undefined)).toMatchObject({ name: 'Column', kind: 'number' })
    expect(describeOsd('OSD_TYPE', meta({ humanName: 'OSD type', description: 'OSD type.', rebootRequired: true }))).toMatchObject({ name: 'Type', about: 'OSD type. Takes effect after a restart.' })
    expect(describeOsd('OSD_NEW', undefined).name).toBe('OSD_NEW')
  })
  it('lists fonts, slot types and channels', () => {
    expect(describeOsd('OSD_FONT', undefined).choices[2]).toEqual({ value: 2, name: 'BF style' })
    expect(describeOsd('OSD5_PARAM3_TYPE', undefined)).toMatchObject({ kind: 'choice' })
    expect(describeOsd('OSD_CHAN', meta({ values: { areBits: false, all: [{ value: 5, name: 'Chan5' }] } })).choices).toEqual([{ value: 5, name: 'Channel 5' }])
    expect(describeOsd('OSD_OPTIONS', meta({ bitmask: { areBits: true, all: [{ value: 0, name: 'UseDecimalPack' }] } })).kind).toBe('bits')
  })
  it('says what an item shows', () => {
    expect(showsWhat(meta({ description: 'Enables display of altitude AGL' }))).toBe('Altitude AGL')
    expect(showsWhat(meta({ description: 'Displays the main battery voltage' }))).toBe('Main battery voltage')
  })
  it('steps a voltage in tenths and stays in range', () => {
    const p = describeOsd('OSD_W_BATVOLT', meta({ range: { min: 0, max: 100 } }))
    expect([osdStep(p, 10), osdStep(p, 10.8), osdWithin(p, 120)]).toEqual([1, 0.1, 100])
  })
})
