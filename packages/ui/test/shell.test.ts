import { describe, expect, it } from 'vitest'
import { formatEndpoint, isBluetooth, isFlightController, parseEndpoint, portName, rate } from '../src/connection/format.ts'
import { configuredModes, toolbarModes } from '../src/shell/modes.ts'
import { matches } from '../src/shell/shortcuts.ts'

const modes = [{ id: 0, name: 'Stabilize' }, { id: 3, name: 'Auto' }, { id: 5, name: 'Loiter' }, { id: 6, name: 'RTL' }, { id: 9, name: 'Land' }]
const params = (...values: number[]) => new Map(values.map((value, i) => [`FLTMODE${i + 1}`, { value }]))

describe('modes', () => {
  it('lists the switch once each, in order', () => expect(configuredModes(params(5, 3, 5, 6, 99, 0), modes, 'ArduCopter2')).toEqual(['Loiter', 'Auto', 'RTL', 'Stabilize']))
  it('reads MODE1 on a rover', () => expect(configuredModes(new Map([['MODE1', { value: 3 }], ['FLTMODE1', { value: 5 }]]), modes, 'ArduRover')).toEqual(['Auto']))
  it('pins all, then the rest, and only what the vehicle has', () => {
    expect(toolbarModes(['Loiter', 'Auto'], ['Auto', 'Land', 'QHOVER'], modes, true)).toEqual({ configured: ['Loiter', 'Auto'], own: ['Land'] })
    expect(toolbarModes(['Loiter', 'Auto'], ['Auto', 'Land', 'QHOVER'], modes, false)).toEqual({ configured: [], own: ['Auto', 'Land'] })
  })
})

describe('connection', () => {
  it('reads a host and a port', () => {
    expect(parseEndpoint('127.0.0.1:5763', 5760)).toEqual({ host: '127.0.0.1', port: 5763 })
    expect(parseEndpoint(' sim.local ', 5760)).toEqual({ host: 'sim.local', port: 5760 })
    expect(parseEndpoint('[::1]:5762', 5760)).toEqual({ host: '::1', port: 5762 })
    for (const bad of ['', 'a b', 'host:0', 'host:70000', 'host:', '::1']) expect(parseEndpoint(bad, 5760), bad).toBeUndefined()
    expect(formatEndpoint('::1', 5760)).toBe('[::1]:5760')
  })
  it('knows a flight controller by its USB ids, as TP does', () => {
    const port = (vendorId: string, productId = '') => ({ path: 'COM7', description: 'x', vendorId, productId })
    expect(isFlightController(port('2dae', '1058'))).toBe(true)
    expect(isFlightController(port('0483', '5740'))).toBe(true)
    expect(isFlightController(port('0483', 'df11'))).toBe(false)
    expect(isFlightController(port('0403'))).toBe(false)
  })
  it('knows a serial port over Bluetooth, on each system', () => {
    expect(isBluetooth({ path: 'COM3', description: 'Standard Serial over Bluetooth link (COM3)' })).toBe(true)
    expect(isBluetooth({ path: '/dev/cu.Bluetooth-Incoming-Port', description: '' })).toBe(true)
    expect(isBluetooth({ path: '/dev/rfcomm0', description: '' })).toBe(true)
    expect(isBluetooth({ path: 'COM11', description: 'SiK radio (COM11)' })).toBe(false)
    expect(isBluetooth({ path: '/dev/cu.debug-console', description: '' })).toBe(false)
  })
  it('names a port without repeating its path', () => {
    expect(portName({ path: 'COM7', description: 'CubeOrange+ (COM7)' })).toBe('CubeOrange+')
    expect(portName({ path: '/dev/ttyUSB0', description: '' })).toBe('ttyUSB0')
    expect(portName({ path: '/dev/cu.usbmodem1101', description: '/dev/cu.usbmodem1101' })).toBe('usbmodem1101')
  })
  it('shows rates', () => expect([rate(612), rate(18862)]).toEqual(['612B/s', '18.42KB/s']))
})

describe('shortcuts', () => {
  const key = (k: string, held: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>> = {}, code = '') => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, code, ...held })
  it('wants exactly the keys named', () => {
    expect(matches('F2', key('F2'), false)).toBe(true)
    expect(matches('F2', key('F2', { altKey: true }), false)).toBe(false)
    expect(matches('Ctrl+K', key('k', { ctrlKey: true }), false)).toBe(true)
    expect(matches('Ctrl+Shift+L', key('L', { ctrlKey: true }), false)).toBe(false)
  })
  it('takes Cmd for Ctrl on macOS', () => {
    expect(matches('Ctrl+K', key('k', { metaKey: true }), true)).toBe(true)
    expect(matches('Ctrl+K', key('k', { ctrlKey: true }), true)).toBe(false)
  })
})
