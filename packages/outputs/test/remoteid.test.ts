import { createServer, type Socket } from 'node:net'
import { expect, it } from 'vitest'
import type { RemoteIdState } from '@tgcs/core/api/remoteid.ts'
import { Emitter } from '@tgcs/core/util/event.ts'
import { sentence } from '@tgcs/core/outputs/nmea.ts'
import { remoteid } from '../src/remoteid.ts'
import { host, rest, until } from './host.ts'

it('speaks to a transmitter once it was heard, with the place of the GPS, and never sends the secret part', { timeout: 30_000 }, async () => {
  const frames = new Emitter<unknown>(), h = host()
  ;(h.link as { onFrame: unknown }).onFrame = frames.event
  const f = remoteid(h.ctx), sent = (name: string) => h.events.filter(([n]) => n === name).map(([, d]) => d as Record<string, unknown>)
  f.handlers['remoteid.identity']({ uasId: 'A1', uasIdType: 1, uaType: 2, operatorId: 'GBR1a2b3c4d5e6f7-xyz', operatorIdType: 0, selfIdType: 0, selfId: 'Survey' }, rest)
  const sockets: Socket[] = []
  const gps = createServer((s) => {
    sockets.push(s)
    s.on('error', () => {})
    const t = setInterval(() => s.write(`${sentence('$GPGGA,033011.40,3521.6000,S,14909.9000,E,1,10,0.8,584.0,M,19.5,M,,')}`), 200)
    s.on('close', () => clearInterval(t))
  })
  await new Promise<void>((r) => gps.listen(0, '127.0.0.1', r))
  await f.handlers['remoteid.gps']({ from: { kind: 'tcp', host: '127.0.0.1', port: (gps.address() as { port: number }).port } }, rest)
  await until(() => h.last<RemoteIdState>('remoteid')?.gps.tone === 'good')
  await new Promise((r) => setTimeout(r, 2600))
  expect(h.events.filter(([n]) => n.startsWith('OPEN_DRONE_ID'))).toEqual([])
  expect(await f.handlers['remoteid.state']({}, rest)).toMatchObject({ found: false, comms: { text: 'No transmitter heard' } })

  const frame = (status: number, error = '') => ({ frame: { sysid: 1, compid: 236, data: { status, error }, is: (n: string) => n === 'OPEN_DRONE_ID_ARM_STATUS' }, vehicle: h.v })
  const beat = setInterval(() => frames.emit(frame(0)), 500)
  try {
    frames.emit(frame(0))
    await until(() => sent('OPEN_DRONE_ID_OPERATOR_ID').length > 0, 15_000)
    expect(sent('OPEN_DRONE_ID_SYSTEM_UPDATE')[0]).toMatchObject({ target_system: 1, target_component: 0, operator_latitude: -353600000, operator_longitude: 1491650000, operator_altitude_geo: 603.5 })
    expect(sent('OPEN_DRONE_ID_BASIC_ID')).toHaveLength(1)
    expect(sent('OPEN_DRONE_ID_SYSTEM')).toHaveLength(1)
    expect(sent('OPEN_DRONE_ID_OPERATOR_ID')[0]).toMatchObject({ operator_id: 'GBR1a2b3c4d5e6f7' })
    expect(h.last<RemoteIdState>('remoteid')).toMatchObject({ found: true, arm: { text: 'Ready' }, status: { text: 'Remote ID OK', tone: 'good' } })
    expect(await f.handlers['remoteid.lines']({}, rest)).toContainEqual(expect.objectContaining({ used: true }))

    f.handlers['remoteid.emergency']({ on: true }, rest)
    expect(sent('OPEN_DRONE_ID_SELF_ID').at(-1)).toMatchObject({ description_type: 1, description: 'Pilot Emergency Status' })
    expect(h.last<RemoteIdState>('remoteid')).toMatchObject({ emergency: true, status: { tone: 'bad' } })
    f.handlers['remoteid.emergency']({ on: false }, rest)
  } finally { clearInterval(beat) }
  frames.emit(frame(1, 'missing location'))
  await until(() => h.last<RemoteIdState>('remoteid')?.arm.text === 'missing location')
  await until(() => h.last<RemoteIdState>('remoteid')?.status.text === 'Remote ID Msg Timeout', 12_000)
  await f.stop?.()
  sockets.forEach((s) => s.destroy())
  gps.close()
})
