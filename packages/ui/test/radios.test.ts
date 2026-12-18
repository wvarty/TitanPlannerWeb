import { describe, expect, it } from 'vitest'
import { bluetoothRadio, cdcOf, usbRadio, type BluetoothDevice, type UsbDevice } from '../src/connection/radios.ts'

const tick = () => new Promise((r) => setTimeout(r, 5))
describe('Bluetooth LE, over the Nordic UART service (TP CommsBLE.cs)', () => {
  function device(mtu: number) {
    const wrote: number[][] = []
    const asked: string[] = []
    const notify = Object.assign(new EventTarget(), { value: undefined as DataView | undefined, startNotifications: () => Promise.resolve(), properties: {} })
    const write = { writeValueWithResponse: async (d: Uint8Array) => {
      if (d.length > mtu) throw new Error('GATT operation failed')
      wrote.push([...d])
    } }
    const d = Object.assign(new EventTarget(), {
      id: 'id1', name: 'ELRS', connected: false,
      gatt: {
        connected: false,
        connect: async () => ({ getPrimaryService: async (id: string) => {
          asked.push(id)
          return { getCharacteristic: async (c: string) => {
            asked.push(c)
            return c.startsWith('6e400002') ? write : notify
          } }
        } }),
        disconnect: () => d.dispatchEvent(new Event('gattserverdisconnected')),
      },
    })
    const say = (...b: number[]) => {
      notify.value = new DataView(Uint8Array.from(b).buffer)
      notify.dispatchEvent(new Event('characteristicvaluechanged'))
    }
    return { d: d as unknown as BluetoothDevice, wrote, asked, say }
  }
  it('hears on one characteristic and writes to the other', async () => {
    const { d, wrote, asked, say } = device(512)
    const heard: number[][] = []
    const radio = bluetoothRadio(d)
    const up = await radio.open((b) => heard.push([...b]), () => {})
    expect(radio.label).toBe('BLE ELRS')
    expect(asked).toEqual(['6e400001-b5a3-f393-e0a9-e50e24dcca9e', '6e400002-b5a3-f393-e0a9-e50e24dcca9e', '6e400003-b5a3-f393-e0a9-e50e24dcca9e'])
    say(1, 2, 3)
    say(4)
    expect(heard).toEqual([[1, 2, 3], [4]])
    void up.write(Uint8Array.of(1))
    await up.write(Uint8Array.of(2))
    expect(wrote).toEqual([[1], [2]])
  })
  it('sends in small parts to a radio that takes no large ones, in order and whole', async () => {
    const { d, wrote } = device(20)
    const up = await bluetoothRadio(d).open(() => {}, () => {})
    const packet = Uint8Array.from({ length: 200 }, (_, i) => i)
    await up.write(packet)
    expect(wrote.flat()).toEqual([...packet])
    expect(Math.max(...wrote.map((w) => w.length))).toBe(20)
  })
  it('says when it was lost, and not when it was let go', async () => {
    const lost: string[] = []
    const a = device(20)
    await bluetoothRadio(a.d).open(() => {}, (why) => lost.push(why))
    a.d.gatt.disconnect()
    expect(lost).toEqual(['BLE ELRS disconnected.'])
    const b = device(20)
    const up = await bluetoothRadio(b.d).open(() => {}, (why) => lost.push(why))
    await up.close()
    expect(lost).toHaveLength(1)
  })
})

describe('WinUSB (TP CommsWinUSB.cs)', () => {
  function device() {
    const calls: unknown[] = []
    const incoming: ((r: { status: string; data?: DataView } | Error) => void)[] = []
    const bulk = (endpointNumber: number, direction: 'in' | 'out') => ({ endpointNumber, direction, type: 'bulk', packetSize: 64 })
    const configuration = { configurationValue: 1, interfaces: [
      { interfaceNumber: 2, alternate: { interfaceClass: 2, interfaceSubclass: 2, endpoints: [{ endpointNumber: 2, direction: 'in', type: 'interrupt', packetSize: 8 }] } },
      { interfaceNumber: 3, alternate: { interfaceClass: 0x0a, interfaceSubclass: 0, endpoints: [bulk(4, 'out'), bulk(3, 'in')] } },
    ] }
    const note = (name: string) => async (...a: unknown[]) => void calls.push([name, ...a])
    const d = {
      vendorId: 0x1209, productId: 0x5741, configuration: null, configurations: [configuration],
      open: note('open'), close: note('close'), selectConfiguration: note('configuration'), claimInterface: note('claim'),
      controlTransferOut: async (s: { request: number; value: number; index: number }, data?: Uint8Array) => void calls.push(['control', s.request, s.value, s.index, data && [...data]]),
      transferIn: (n: number) => new Promise((done, fail) => {
        calls.push(['in', n])
        incoming.push((r) => (r instanceof Error ? fail(r) : done(r)))
      }),
      transferOut: async (n: number, data: Uint8Array) => void calls.push(['out', n, [...data]]),
    }
    return { d: d as unknown as UsbDevice, calls, incoming }
  }
  it('finds the serial interface, and no other', () => {
    expect(cdcOf(device().d)).toMatchObject({ configuration: 1, control: 2, data: 3, input: { endpointNumber: 3 }, output: { endpointNumber: 4 } })
    expect(cdcOf({ configurations: [{ configurationValue: 1, interfaces: [] }] } as unknown as UsbDevice)).toBeUndefined()
  })
  it('sets the speed, 8N1, DTR and RTS, and carries bytes both ways', async () => {
    const { d, calls, incoming } = device()
    const heard: number[][] = []
    const radio = usbRadio(d, () => 57600)
    expect(radio.label).toBe('WINUSB_VID_1209_PID_5741')
    const up = await radio.open((b) => heard.push([...b]), () => {})
    expect(calls).toEqual([
      ['open'], ['configuration', 1], ['claim', 2], ['claim', 3],
      ['control', 0x20, 0, 2, [0x00, 0xe1, 0, 0, 0, 0, 8]], ['control', 0x22, 3, 2, undefined], ['in', 3],
    ])
    incoming[0]!({ status: 'ok', data: new DataView(Uint8Array.of(7, 8).buffer) })
    await tick()
    expect(heard).toEqual([[7, 8]])
    await up.write(Uint8Array.of(9))
    expect(calls.at(-1)).toEqual(['out', 4, [9]])
  })
  it('says once that it was unplugged', async () => {
    const { d, incoming } = device()
    const lost: string[] = []
    await usbRadio(d).open(() => {}, (why) => lost.push(why))
    incoming[0]!(new Error('The device was disconnected.'))
    await tick()
    expect(lost).toEqual(['WINUSB_VID_1209_PID_5741 was unplugged, or stopped working.'])
  })
})
