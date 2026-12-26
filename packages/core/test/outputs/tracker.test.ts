import { describe, expect, it } from 'vitest'
import { pointAt, trackerSetup, wrap180, type TrackerConfig } from '@tgcs/core/outputs/tracker.ts'
import { publicOperatorId, remoteIdMessages, remoteIdTime, remoteIdUpdate, type RemoteIdIdentity } from '@tgcs/core/outputs/opendroneid.ts'

const axis = { range: 360, pulses: 1000, center: 1500, trim: 0, reverse: false, speed: 100, acceleration: 5 }
const config = (o: Partial<TrackerConfig> = {}): TrackerConfig => ({ type: 'maestro', pan: axis, tilt: { ...axis, range: 90 }, ...o })
const text = (b: Uint8Array) => new TextDecoder().decode(b)
describe('antenna tracker', () => {
  it('sets a Maestro up and turns it in quarters of a microsecond', () => {
    expect([...trackerSetup(config())]).toEqual([0x87, 0, 100, 0, 0x87, 1, 100, 0, 0x89, 0, 5, 0, 0x89, 1, 5, 0])
    const { bytes, pan, tilt } = pointAt(config(), 90, 45)
    expect([pan, tilt]).toEqual([1750, 2000])
    // 2000 * 4 = 8000 = 62 * 128 + 64; 1750 * 4 = 7000 = 54 * 128 + 88
    expect([...bytes]).toEqual([0x84, 1, 64, 62, 0x84, 0, 88, 54])
  })
  it('takes the trim away, reverses, and stays within the pulses', () => {
    expect(pointAt(config({ pan: { ...axis, trim: 90 } }), 90, 0).pan).toBe(1500)
    expect(pointAt(config({ pan: { ...axis, reverse: true } }), 90, 0).pan).toBe(1250)
    expect(pointAt(config(), 0, 89).tilt).toBe(2000)
    expect(pointAt(config({ pan: { ...axis, range: 180 } }), 170, 0).pan).toBe(2000)
  })
  it('reaches what is behind over the top when the tilt can', () => {
    const c = config({ pan: { ...axis, range: 180 }, tilt: { ...axis, range: 180, trim: 90 } })
    // behind and 30 degrees up: ahead and 150 degrees up
    expect(pointAt(c, 180, 30)).toMatchObject({ pan: 1500, tilt: Math.trunc(1500 + (1000 / 180) * 60) })
    expect(pointAt(c, -135, 30)).toMatchObject({ pan: 1750 })
  })
  it('writes the lines of the other two', () => {
    expect(text(pointAt(config({ type: 'ardutracker' }), 90, 45).bytes)).toBe('!!!PAN:1750,TLT:2000\n')
    expect(text(pointAt(config({ type: 'degree' }), 90.25, -4.5).bytes)).toBe('!!!PAN:0902,TLT:-0045\n')
    expect(trackerSetup(config({ type: 'degree' }))).toHaveLength(0)
  })
  it('wraps', () => { expect([190, -190, 540, 180].map(wrap180)).toEqual([-170, 170, 180, 180]) })
})

const who: RemoteIdIdentity = { uasId: '1581F5', uasIdType: 1, uaType: 2, operatorId: 'GBR1a2b3c4d5e6f7-xyz', operatorIdType: 0, selfIdType: 0, selfId: 'Survey' }
describe('Remote ID', () => {
  const ms = Date.UTC(2026, 0, 1)
  it('never has the secret part of an operator ID', () => {
    expect(publicOperatorId('GBR1a2b3c4d5e6f7-xyz', 0)).toBe('GBR1a2b3c4d5e6f7')
    expect(publicOperatorId('FIN87astrdge12k8', 0)).toBe('FIN87astrdge12k8')
    expect(JSON.stringify(remoteIdMessages(who, undefined, false, 3, ms))).not.toContain('xyz')
  })
  it('says who, where and since when', () => {
    const at = { lat: -35.36, lng: 149.165, altEllipsoid: 603.5 }
    const [basic, system, self, operator] = remoteIdMessages(who, at, false, 3, ms)
    expect(basic![1]).toMatchObject({ target_system: 3, target_component: 0, id_type: 1, ua_type: 2, uas_id: [49, 53, 56, 49, 70, 53, ...new Array<number>(14).fill(0)] })
    expect(system![1]).toMatchObject({ operator_location_type: 1, operator_latitude: -353600000, operator_longitude: 1491650000, operator_altitude_geo: 603.5, area_count: 1, area_ceiling: -1000, area_floor: -1000, timestamp: remoteIdTime(ms) })
    expect(self![1]).toMatchObject({ description_type: 0, description: 'Survey' })
    expect(operator![1]).toMatchObject({ operator_id: 'GBR1a2b3c4d5e6f7' })
    expect(remoteIdTime(Date.UTC(2019, 0, 1))).toBe(0)
    expect(remoteIdUpdate(at, 3, ms)[1]).toMatchObject({ operator_latitude: -353600000, timestamp: 220924800 })
  })
  it('declares an emergency', () => { expect(remoteIdMessages(who, undefined, true, 3, ms)[2]![1]).toMatchObject({ description_type: 1, description: 'Pilot Emergency Status' }) })
})
