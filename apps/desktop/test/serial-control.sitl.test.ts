/** The vehicle's own serial ports over the link: a radio on its TELEM1, and its GPS. */
import { connect, createServer, type Socket } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MSG_ID } from '@tgcs/core/mavlink/index.ts'
import { FakeRadio } from '../../../packages/core/test/sik/fake-radio.ts'
import { sitlMissing } from '../../../packages/transports/test/sitl.ts'
import { Bench } from './bench.ts'

const missing = await sitlMissing('copter')
describe.skipIf(missing)(missing ? `SERIAL_CONTROL: SKIPPED, ${missing}` : 'SERIAL_CONTROL', () => {
  const b = new Bench(), radio = new FakeRadio(0x4e, 'SiK 1.9 on HM-TRP')
  const sockets: Socket[] = []
  const server = createServer((s) => {
    sockets.push(s)
    radio.out = (d) => void s.write(d)
    s.on('data', (d) => radio.take(new Uint8Array(d)))
    s.on('error', () => undefined)
  })
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    await b.start({ vehicle: 'copter', speedup: 1, args: ['--serial1', `tcpclient:127.0.0.1:${(server.address() as { port: number }).port}`] })
    await b.until('the radio hears the vehicle', () => sockets.length > 0)
  }, 120_000)
  afterAll(async () => {
    await b.stop()
    sockets.forEach((s) => s.destroy())
    server.close()
  })

  it('reads and writes the settings of a radio on TELEM1, and gives the port back', async () => {
    const way = { kind: 'vehicle', vehicle: b.key } as const
    const { local } = await b.client.call('sik.load', { way })
    expect(local.settings.find((s) => s.name === 'NETID')?.value).toBe(25)
    expect(local.settings.length).toBe(radio.regs.size)
    await b.client.call('sik.save', { way, local: { changes: [{ id: 'S3', name: 'NETID', value: 77 }] } })
    expect(radio.regs.get('S3')!.value).toBe(77)
    expect(radio.saved).toBe(1)
    expect((await b.client.call('sik.load', { way })).local.settings.find((s) => s.name === 'NETID')?.value).toBe(77)
    // the vehicle's telemetry goes through the radio again
    let heard = 0
    sockets.at(-1)!.on('data', (d) => (heard += d.filter((x) => x === 0xfd || x === 0xfe).length))
    await b.until('MAVLink goes out on the port', () => heard > 3, 15_000)
  }, 90_000)

  it('passes the GPS on, byte for byte, and the vehicle has it back after', async () => {
    await b.until('it has a fix', () => Number(b.state.gpsstatus) >= 3)
    const stop = new AbortController()
    let port = 0
    const run = b.client.call('passthrough.run', { vehicle: b.key, port: await freePort(), everywhere: false }, { signal: stop.signal, onProgress: (p) => { port = p.port } })
    await b.until('the port is there', () => port > 0)
    const got: number[] = []
    const client = connect(port, '127.0.0.1')
    client.on('data', (d) => got.push(...d))
    const messages = () => {
      let good = 0, bad = 0
      for (let i = 0; i + 8 <= got.length; i++) {
        if (got[i] !== 0xb5 || got[i + 1] !== 0x62) continue
        const end = i + 6 + (got[i + 4]! | (got[i + 5]! << 8))
        if (end + 2 > got.length) break
        let a = 0, c = 0
        for (let n = i + 2; n < end; n++) c = (c + (a = (a + got[n]!) & 255)) & 255
        if (got[end] === a && got[end + 1] === c) good++
        else bad++
        i = end + 1
      }
      return { good, bad }
    }
    await b.until('whole u-blox messages came', () => messages().good > 40, 20_000)
    const { bad } = messages()
    expect(bad).toBeLessThanOrEqual(1) // one it begins or ends in
    stop.abort()
    await run
    client.destroy()
    const time = async () => Number((await b.client.call('inspector.last', { vehicle: b.key, msgid: MSG_ID.GPS_RAW_INT }))?.['time_usec'])
    const was = await time()
    await b.until('the vehicle hears its GPS again', async () => (await time()) > was + 2e6 && Number(b.state.gpsstatus) >= 3, 20_000)
  }, 90_000)
})
const freePort = () => new Promise<number>((r) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number }
    s.close(() => { r(port) })
  })
})
