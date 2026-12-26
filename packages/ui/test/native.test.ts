import { describe, expect, it } from 'vitest'
import { encodeV2, FrameParser } from '@tgcs/core/mavlink/frame.ts'
import { findSpeed, looksLikeModule, portsOf } from '../src/connection/native.ts'
import type { NativeOpen, NativePort } from '../src/connection/native-radio.ts'

const cp210x: NativePort = { device: '/dev/bus/usb/001/002', port: 0, vendorId: 0x10c4, productId: 0xea60, name: 'CP2102', allowed: true }

describe('a TitanLRS TX on a phone', () => {
  it('is woken by a heartbeat, at the speed it answers', async () => {
    const opened: number[] = [], closed: number[] = []
    const host = {
      async open(what: NativeOpen, onData: (d: Uint8Array) => void) {
        const baud = what.kind === 'usb' ? what.baud : 0, parser = new FrameParser()
        opened.push(baud)
        return {
          // silent until a packet comes in, and only at its own speed
          async write(d: Uint8Array) { if (baud === 115200 && parser.push(d).length) onData(encodeV2('HEARTBEAT', { type: 0 }, { sysid: 1, compid: 241 })) },
          async close() { closed.push(baud) },
        }
      },
    }
    expect(await findSpeed(host, cp210x, [460800, 115200, 57600], 255, 30)).toBe(115200)
    expect(opened).toEqual([460800, 115200])
    expect(closed).toEqual(opened)
    expect(await findSpeed(host, cp210x, [460800], 255, 30)).toBeUndefined()
  })
  it('is the only kind that is sent anything unasked', () => {
    expect(looksLikeModule(cp210x)).toBe(true)
    expect(looksLikeModule({ vendorId: 0x2dae, productId: 0x1058 })).toBe(false)
  })
  it('is the same one when it is plugged in again, and has its network when that is up', () => {
    const [before] = portsOf([cp210x], []), [after] = portsOf([{ ...cp210x, device: '/dev/bus/usb/001/007' }], [])
    expect(after!.id).toBe(before!.id)
    expect(portsOf([cp210x], ['192.168.1.4', '10.73.1.2']).map((p) => p.net)).toEqual([true, false])
    expect(new Set(portsOf([cp210x, cp210x], []).flatMap((p) => [p.id, p.label])).size).toBe(4)
  })
})
