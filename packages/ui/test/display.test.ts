import { describe, expect, it } from 'vitest'
import { flyTabs, isDisplayed } from '../src/fly/tabs.tsx'
import { displayFlags, formatLayout, parseLayout, presets } from '../src/stores/display.ts'

const off = (d: Record<string, boolean>) => displayFlags.filter((f) => !d[f])

describe('layouts: TP DisplayView.cs', () => {
  it('Basic and Advanced have what TP\'s have, but the Gauges tab can be added', () => {
    expect(displayFlags).toHaveLength(85)
    const both = ['displayStandardParams', 'displayAdvancedParams', 'displayParamCommitButton', 'standardFlightModesOnly', 'autoHideMenuForce', 'lockQuickView']
    expect(off(presets.Basic).sort()).toEqual([...both, 'displayTerminal', 'displayAdvActionsTab', 'displayStatusTab', 'displayScriptsTab', 'isAdvancedMode'].sort())
    expect(off(presets.Advanced).sort()).toEqual([...both, 'displaySimpleActionsTab'].sort())
  })
  it('what is written is read again', () => {
    const mine = { name: 'Custom' as const, display: { ...presets.Basic, displayJoystick: false, lockQuickView: true } }
    expect(parseLayout(formatLayout(mine))).toEqual(mine)
  })
  it('reads TP\'s JSON, with its own defaults for what is not named, and the full list whatever it says', () => {
    const l = parseLayout('{"displayName":2,"displaySimulation":true,"displayGaugesTab":false,"displayFullParamList":false,"displayStandardParams":true}')!
    expect(l.name).toBe('Custom')
    expect(l.display).toMatchObject({ displaySimulation: true, displayGaugesTab: false, displayFullParamList: true, displayStandardParams: false, displayJoystick: true, displayStatusTab: false })
    expect(parseLayout('{}')!.display.displaySimulation).toBe(false)
  })
  it('reads the XML of TP\'s older ones', () => {
    const l = parseLayout('<?xml version="1.0"?>\n<DisplayView xmlns:xsi="x">\n<displayName>Advanced</displayName><displayStatusTab>true</displayStatusTab><displayPoiMenu>false</displayPoiMenu></DisplayView>')!
    expect(l.name).toBe('Advanced')
    expect(l.display).toMatchObject({ displayStatusTab: true, displayPoiMenu: false, displayTuningTab: true })
  })
  it('anything else is no layout', () => {
    for (const t of ['', 'x', '{', '<Config/>']) expect(parseLayout(t)).toBeUndefined()
  })
})
it('FLY tabs as TP\'s Displayed()', () => {
  const hidden = (d: typeof presets.Basic) => flyTabs.map((t) => t.id).filter((id) => !isDisplayed(id, d))
  expect(hidden(presets.Advanced)).toEqual([])
  expect(hidden(presets.Basic)).toEqual(['tabStatus', 'tabScripts'])
  expect(hidden({ ...presets.Basic, displaySimpleActionsTab: false, displayGaugesTab: false })).toEqual(['tabActions', 'tabStatus', 'tabScripts', 'tabGauges'])
})
