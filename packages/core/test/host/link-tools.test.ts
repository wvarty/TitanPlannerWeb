import { beforeEach, expect, it } from 'vitest'
import type { HostContext } from '../../src/host/feature.ts'
import { linkTools } from '../../src/host/link-tools.ts'
import { sharedState } from '../../src/state/shared.ts'
import { openLink } from '../link/fake.ts'

beforeEach(() => sharedState.customFieldNames.clear())
function start() {
  const l = openLink(), events: [string, unknown][] = []
  l.heartbeat()
  const { handlers: h } = linkTools({
    links: () => [l.link], at: () => [l.link, l.vehicle()], emit: ((e: string, d: unknown) => void events.push([e, d])) as HostContext['emit'],
  } as unknown as HostContext) as unknown as { handlers: Record<string, (a: unknown) => unknown> }
  return { ...l, h, events, call: (name: string, a: object) => h[name]!({ vehicle: l.vehicle().key, linkId: l.link.id, ...a }) }
}
it('sends a text with its severity, and the clock', () => {
  const s = start()
  s.call('vehicle.sendText', { severity: 5, text: 'Gate 4 passed' })
  expect(s.t.of('STATUSTEXT').at(-1)).toMatchObject({ severity: 5, text: 'Gate 4 passed' })
  const before = Date.now()
  s.call('vehicle.sendSystemTime', {})
  const d = s.t.of('SYSTEM_TIME').at(-1)!
  expect(d.time_boot_ms).toBe(0)
  expect(Number(d.time_unix_usec / 1000n)).toBeGreaterThanOrEqual(before)
})
it('takes an offset off the altitude shown', () => {
  const s = start()
  s.vehicle().state.alt = 120
  s.call('vehicle.setAltOffset', { offset: 100 })
  expect(s.vehicle().state.alt).toBe(20)
  s.call('vehicle.setAltOffset', { offset: 0 })
  expect(s.vehicle().state.alt).toBe(120)
})
it('changes the framing, and signs only with a key', () => {
  const s = start(), v = s.vehicle()
  s.call('link.setProtocol', { mavlink2: false })
  expect(s.link.info).toMatchObject({ mavlink2: false, signing: false })
  expect(() => s.call('link.setProtocol', { signing: true })).toThrow(/no signing key/)
  expect(v.signing).toBe(false)
  v.setSigningKey(new Uint8Array(32).fill(7))
  s.call('link.setProtocol', { signing: false })
  s.call('link.setProtocol', { signing: true })
  expect(s.link.info).toMatchObject({ mavlink2: true, signing: true })
})
it('keeps the fields the settings name, and tells of new ones', () => {
  const s = start()
  expect(s.call('state.customFields', { known: { customfield3: 'MAV_WINDSPD' } })).toEqual({ customfield3: 'MAV_WINDSPD' })
  expect(sharedState.customField('MAV_WINDSPD')).toBe('customfield3')
  expect(s.events).toEqual([])
  expect(sharedState.customField('MAV_FUEL')).toBe('customfield0')
  expect(s.events).toEqual([['customFields', { customfield3: 'MAV_WINDSPD', customfield0: 'MAV_FUEL' }]])
})
