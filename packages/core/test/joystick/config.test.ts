import { describe, expect, it } from 'vitest'
import {
  configFileDevice, configFileName, configSaved, defaultConfigType, emptyConfig, exportConfigs, importConfigs, loadConfig, parseConfigFileName, readButtons, readChannels, saveConfig, type ConfigStore,
} from '../../src/joystick/config.ts'

const store = (files: Record<string, string> = {}): ConfigStore & { all: Map<string, string> } => {
  const all = new Map(Object.entries(files))
  return {
    all, read: (f) => all.get(f), files: () => [...all.keys()],
    write: (w) => Object.entries(w).forEach(([k, v]) => {
      all.delete(k)
      all.set(k, v)
    }),
  }
}
const withAxis = (axis: 'X' | 'Y' | 'Z', expo = 0) => {
  const c = emptyConfig()
  c.channels[1] = { axis, reverse: true, expo }
  return c
}

// TP MissionPlannerTests/ArduPilot/JoystickConfigFileTests.cs
describe('JoystickConfigFileTests', () => {
  it('ConfigurationsFromBeforeKeepTheirNames', () => {
    expect(configFileName('joystickaxis', 'ArduPlane', '')).toBe('joystickaxisArduPlane.xml')
    expect(configFileName('joystickbuttons', '', null)).toBe('joystickbuttons.xml')
    expect(parseConfigFileName('joystickaxis', 'joystickaxisArduCopter2.xml')).toEqual({ type: 'ArduCopter2', device: '' })
    expect(parseConfigFileName('joystickbuttons', 'joystickbuttons.xml')).toEqual({ type: '', device: '' })
  })
  it('EachJoystickHasItsOwnPerType', () => {
    const name = configFileName('joystickaxis', 'ArduRover', 'T-Flight Hotas X')
    expect(name).toBe('joystickaxisArduRover-T-Flight Hotas X.xml')
    expect(parseConfigFileName('joystickaxis', name)).toEqual({ type: 'ArduRover', device: 'T-Flight Hotas X' })
    expect(parseConfigFileName('joystickbuttons', 'joystickbuttons-Gamepad.xml')).toEqual({ type: '', device: 'Gamepad' })
  })
  it('JoystickNamesAreMadeSafeForFiles', () => {
    expect(configFileDevice(' Pad/1: |x? ')).toBe('Pad_1_ _x_')
    expect(configFileName('joystickaxis', 'ArduPlane', 'Pad/1')).toBe('joystickaxisArduPlane-Pad_1.xml')
  })
  it('OtherFilesAreNotConfigurations', () => {
    expect(parseConfigFileName('joystickaxis', 'joystickaxisArduSub.xml')).toBeNull()
    expect(parseConfigFileName('joystickaxis', 'joystickbuttonsArduPlane.xml')).toBeNull()
    expect(parseConfigFileName('joystickaxis', 'joystickaxisArduPlane.xml.tmp')).toBeNull()
  })
})

describe('the files', () => {
  it('reads what .NET wrote: no mode, nil, and fewer entries than there are slots', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<ArrayOfJoyButton xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <JoyButton><buttonno>3</buttonno><function>Do_Set_Servo</function><p1>9</p1><p2>1500.5</p2><p3>0</p3><p4>0</p4><state>false</state></JoyButton>
  <JoyButton><buttonno>4</buttonno><function>ChangeMode</function><mode>Alt &amp; Hold</mode><p1>0</p1><p2>0</p2><p3>0</p3><p4>0</p4><state>true</state></JoyButton>
  <JoyButton><buttonno>5</buttonno><function>Something_New</function></JoyButton>
</ArrayOfJoyButton>`
    const b = readButtons(xml)
    expect(b).toHaveLength(128)
    expect(b[0]).toMatchObject({ buttonno: 3, function: 'Do_Set_Servo', p1: 9, p2: 1500.5, mode: '' })
    expect(b[1]).toMatchObject({ mode: 'Alt & Hold', state: true })
    // a function that is not known does nothing, rather than be another one
    expect(b[2]!.buttonno).toBe(-1)
    expect(b[3]!.buttonno).toBe(-1)
    expect(() => readChannels('<a/>')).toThrow(/JoyChannel/)
  })
  it('come back as they were saved', () => {
    const s = store(), c = withAxis('X', -20)
    c.channels[18] = { axis: 'UINT16_MAX', reverse: false, expo: 0 }
    c.buttons[0] = { buttonno: 0, function: 'ChangeMode', mode: 'a<b>&c', p1: 1, p2: 2.5, p3: 3, p4: 4, state: false }
    saveConfig(s, 'ArduCopter2', 'Pad', c)
    expect(s.files()).toEqual(['joystickbuttonsArduCopter2-Pad.xml', 'joystickaxisArduCopter2-Pad.xml'])
    expect(loadConfig(s, 'ArduCopter2', 'Pad')).toEqual(c)
  })
})

describe('which is loaded: TP LoadConfig', () => {
  const axis = (s: ConfigStore, type: 'ArduPlane' | 'ArduCopter2', device: string, keep = false) => loadConfig(s, type, device, keep ? withAxis('Z') : undefined).channels[1]!.axis
  it('its own, then the type\'s from before, then what is shown, then the one saved last', () => {
    const s = store()
    expect(axis(s, 'ArduPlane', 'Pad')).toBe('None')
    saveConfig(s, 'ArduCopter2', 'Other', withAxis('Z'))
    expect(axis(s, 'ArduPlane', 'Pad')).toBe('None')
    saveConfig(s, 'ArduCopter2', 'Pad', withAxis('Y'))
    expect(axis(s, 'ArduPlane', 'Pad')).toBe('Y')
    expect(axis(s, 'ArduPlane', 'Pad', true)).toBe('Z')
    saveConfig(s, 'ArduPlane', '', withAxis('X'))
    expect(axis(s, 'ArduPlane', 'Pad', true)).toBe('X')
    expect([configSaved(s, 'ArduPlane', 'Pad'), configSaved(s, 'ArduRover', 'Pad')]).toEqual([true, false])
  })
  it('starts with the vehicle\'s type, the one saved last, or the newest file\'s', () => {
    const s = store()
    expect(defaultConfigType(s, 'Pad', undefined, undefined)).toBe('')
    saveConfig(s, 'ArduRover', 'Pad', emptyConfig())
    expect(defaultConfigType(s, 'Pad', undefined, undefined)).toBe('ArduRover')
    expect(defaultConfigType(s, 'Pad', undefined, 'ArduPlane')).toBe('ArduPlane')
    expect(defaultConfigType(s, 'Pad', 'ArduCopter2', 'ArduPlane')).toBe('ArduCopter2')
  })
})

describe('export and import: TP ExportConfig, ImportConfig', () => {
  it('puts all in one file and takes them out again', () => {
    const a = store(), b = store()
    saveConfig(a, 'ArduPlane', 'Pad', withAxis('X'))
    saveConfig(a, 'ArduCopter2', 'Stick', withAxis('Y'))
    importConfigs(b, exportConfigs(a), 'Pad')
    expect(b.all).toEqual(a.all)
  })
  it('one from before replaces the joystick\'s own too, unless the file has it', () => {
    const from = store(), to = store()
    saveConfig(from, 'ArduPlane', '', withAxis('X'))
    saveConfig(to, 'ArduPlane', 'Pad', withAxis('Y'))
    importConfigs(to, exportConfigs(from), 'Pad')
    expect(loadConfig(to, 'ArduPlane', 'Pad').channels[1]!.axis).toBe('X')
    saveConfig(from, 'ArduPlane', 'Pad', withAxis('Z'))
    importConfigs(to, exportConfigs(from), 'Pad')
    expect(loadConfig(to, 'ArduPlane', 'Pad').channels[1]!.axis).toBe('Z')
  })
  it('says what is wrong with a file, and changes nothing', () => {
    const s = store()
    expect(() => exportConfigs(s)).toThrow('No joystick configurations are saved')
    expect(() => importConfigs(s, new Uint8Array([1, 2, 3]), 'Pad')).toThrow('not a joystick config file')
    const bad = store({ 'joystickaxisArduPlane.xml': '<x/>' })
    expect(() => importConfigs(s, exportConfigs(bad), 'Pad')).toThrow()
    expect(s.files()).toEqual([])
  })
})
