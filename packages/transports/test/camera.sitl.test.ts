/** ArduPilot's own gimbal manager and camera, commanded through the host's camera feature. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CameraView } from '@tgcs/core/api/camera.ts'
import type { CommandResult } from '@tgcs/core/api/link.ts'
import { camera } from '@tgcs/core/host/camera.ts'
import type { HostContext } from '@tgcs/core/host/feature.ts'
import { Link } from '@tgcs/core/link/index.ts'
import { TcpTransport } from '../src/index.ts'
import { sitlMissing, startSitl, type Sitl } from './sitl.ts'
import { until } from './util.ts'

const missing = await sitlMissing('copter')
describe.skipIf(missing)('camera and gimbal of SITL', () => {
  let sitl: Sitl, link: Link, stop: (() => unknown) | undefined
  let call: <T>(name: string, a?: object) => T
  beforeAll(async () => {
    // a servo mount and a servo shutter
    sitl = await startSitl({ vehicle: 'copter', params: { MNT1_TYPE: 1, MNT1_PITCH_MIN: -90, MNT1_PITCH_MAX: 20, MNT1_YAW_MIN: -180, MNT1_YAW_MAX: 180, SERVO9_FUNCTION: 6, SERVO10_FUNCTION: 7, CAM1_TYPE: 1 } })
    link = new Link({ id: 'L', label: 'SITL', kind: 'tcp', transport: new TcpTransport(sitl.host, sitl.port) })
    const ctx = { links: () => [link], selected: () => [link, link.vehicle(1, 1)], onLink: (cb: (l: Link) => unknown) => void cb(link), emit: () => {}, config: link.config } as unknown as HostContext
    const f = camera(ctx) as unknown as { handlers: Record<string, (a: object, c: object) => unknown>; stop(): void }
    stop = () => { f.stop() }
    call = (name, a = {}) => f.handlers[`camera.${name}`]!(a, { signal: new AbortController().signal, progress: () => {} }) as never
    await link.connect()
  })
  afterAll(async () => { stop?.(); await link?.close(); await sitl?.stop() })

  const view = (): CameraView => call('view')
  it('finds both by itself', async () => {
    await until(() => view().gimbal?.found === true && view().active !== null && view().cameras.some((c) => c.known), 60_000)
    console.log(JSON.stringify(view()))
    expect(view().gimbal).toMatchObject({ canRetract: true, canNeutral: true, canPoint: true })
  })
  it('points down, and by rates until stopped', async () => {
    expect(await call<Promise<CommandResult>>('act', { action: 'pointDown' })).toMatchObject({ outcome: 'accepted' })
    await until(() => Math.abs((view().gimbal?.pitch ?? 0) + 90) < 3, 30_000)
    await call('rates', { pitch: 20, yaw: 0, lock: false })
    await until(() => (view().gimbal?.pitch ?? -90) > -70, 30_000)
    expect(await call<Promise<CommandResult>>('rates', { pitch: 0, yaw: 0, lock: false })).toMatchObject({ outcome: 'accepted' })
    await new Promise((r) => setTimeout(r, 1500))
    const held = view().gimbal!.pitch!
    await new Promise((r) => setTimeout(r, 1500))
    expect(Math.abs(view().gimbal!.pitch! - held)).toBeLessThan(2)
    expect(await call<Promise<CommandResult>>('act', { action: 'neutral' })).toMatchObject({ outcome: 'accepted' })
    await until(() => Math.abs(view().gimbal?.pitch ?? -90) < 3, 30_000)
  })
  it('takes a picture', async () => {
    expect(await call<Promise<CommandResult>>('act', { action: 'takePicture' })).toMatchObject({ outcome: 'accepted' })
  })
})
