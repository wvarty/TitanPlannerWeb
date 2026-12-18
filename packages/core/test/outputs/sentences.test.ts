import { readFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { CotRound, cotXml, defaultCotSettings, type CotSettings, type CotVehicle } from '../../src/outputs/cot.ts'
import { undulation } from '../../src/outputs/geoid.ts'
import { gpsWeek, microdronesLine, microdronesRound } from '../../src/outputs/microdrones.ts'
import { checksum, LineReader, nmeaRound, readGga, sentence } from '../../src/outputs/nmea.ts'

const time = new Date(Date.UTC(2026, 11, 17, 9, 5, 3, 120))
const state = { lat: -35.363261, lng: 149.16523, altasl: 584.1, gpsstatus: 4, satcount: 12, gpshdop: 0.8, yaw: 7.25, roll: -1.5, pitch: 2, groundcourse: 8.6, groundspeed: 10 }

describe('NMEA', () => {
  it('writes what TP does', () => {
    const lines = nmeaRound(state, time, 19.2, { lat: -35.363261, lng: 149.16523, alt: 584 }).split('\r\n')
    expect(lines.pop()).toBe('')
    expect(lines.map((l) => l.slice(0, -3))).toEqual([
      '$GPGGA,090503.120,3521.79566,S,14909.91380,E,1,12,0.8,584.1,M,19.2,M,,',
      '$GPGLL,3521.80,S,14909.91,E,090503.120,A,A',
      '$GPHDG,7.3,0,E,0,E',
      '$GPVTG,009,007,19.4,36.0',
      '$GPRMC,090503.120,A,3521.79566,S,14909.91380,E,19.4,8.6,171226,0,E,A',
      '$GPHOM,090503.120,3521.79566,S,14909.91380,E,584,M,',
      '$GPRPY,-1.50000,2.00000,7.25000,',
    ])
    for (const l of lines) expect(l.slice(-3)).toBe(`*${checksum(l)}`)
    expect(checksum('$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47')).toBe('47')
    expect(nmeaRound({ ...state, lat: 10.99999999, gpsstatus: 1 }, time, 0)).toContain(',1100.00000,N,14909.91380,E,0,')
  })
  it('reads a GPS, and says why it can’t', () => {
    const { fix } = readGga('$GNGGA,123519,4807.038,N,01131.000,W,4,08,0.9,545.4,M,46.9,M,,*4A'.replace(/\*..$/, (m) => `*${checksum('$GNGGA,123519,4807.038,N,01131.000,W,4,08,0.9,545.4,M,46.9,M,,') || m}`))
    expect(fix).toMatchObject({ lng: -(11 + 31 / 60), alt: 545.4, quality: 4, satellites: 8, hdop: 0.9 })
    expect(fix!.lat).toBeCloseTo(48.1173, 6)
    expect(fix!.altEllipsoid).toBeCloseTo(592.3, 6)
    expect(readGga('$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*48')).toMatchObject({ why: 'bad checksum' })
    expect(readGga(sentence('$GPGGA,123519,,,,,0,00,99.9,,M,,M,,').trim())).toMatchObject({ why: 'no fix' })
    expect(readGga(sentence('$GPRMC,1'))).toMatchObject({ why: 'not GGA' })
    const r = new LineReader()
    expect([r.push(new TextEncoder().encode('$A\r\n$B')), r.push(new TextEncoder().encode('C\n'))]).toEqual([['$A'], ['$BC']])
  })
  it('knows the geoid as NIMA’s own program does', () => {
    const d = JSON.parse(readFileSync(new URL('../../../outputs/src/data/egm96.json', import.meta.url), 'utf8')) as Record<'cc' | 'cs' | 'hc' | 'hs', string>
    const un = (s: string) => new Float32Array(Uint8Array.from(inflateRawSync(Buffer.from(s, 'base64'))).buffer)
    const c = { cc: un(d.cc), cs: un(d.cs), hc: un(d.hc), hs: un(d.hs) }
    // F477's OUTPUT.DAT
    for (const [lat, lng, n] of [[38.628155, 269.779155, -31.628], [-14.621217, 305.021114, -2.969], [46.874319, 102.448729, -43.575], [-23.617446, 133.874712, 15.871], [38.625473, 359.9995, 50.066], [-0.466744, 0.0023, 17.329]] as const) {
      expect(undulation(c, lat, lng)).toBeCloseTo(n, 2)
    }
  })
})

describe('microdrones', () => {
  it('ends each line with the inverted sum', () => {
    expect(gpsWeek(Date.UTC(1980, 0, 13, 0, 0, 5))).toEqual({ week: 1, seconds: 5 })
    expect(microdronesLine('#3,0,0,0,0,')).toBe('#3,0,0,0,0,13\r\n') // from the protocol's own example, in TP's source
    const r = microdronesRound({ ...state, lat: 0, lng: 0, alt: 0, groundcourse: 90, verticalspeed: 0.5, roll: 180, press_temp: 2158, mx: 1, my: 2, mz: -3 }, 25, Date.UTC(1980, 0, 13))
    expect(r.split('\r\n').map((l) => l.replace(/,\d+$/, ','))).toEqual(['#1,28,07,2,1,1,1,2,16000,0,2,', '#4,2,0,1,25,', '#5,637813700,0,0,0.81,12,', '#6,10,0,0.5,2,', '#7,3.14159265358979,0.0349065850398866,0.126536370769589,', '#8,0,0,2158,', '#9,1,2,-3,', ''])
  })
})

describe('Cursor on Target', () => {
  const now = time.getTime()
  const v = (o: Partial<CotVehicle> = {}): CotVehicle => ({ connection: 'a', sysid: 1, compid: 1, autopilot: 3, lat: -35.363261, lng: 149.16523, altMsl: 584, groundspeed: 12.345, course: 90, horizontalAccuracy: 1.25, verticalAccuracy: 0, lastPacket: now, playback: false, ...o })
  const settings: CotSettings = { ...defaultCotSettings, rows: [{ sysid: '1', uid: 'HAWK', takv: true, callsign: 'Hawk <1>', vmf: 'x' }] }
  it('writes an event', () => {
    const [e] = new CotRound().build([v()], settings, now, () => 19)
    expect(cotXml(e!, false)).toBe('<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n<event version="2.0" uid="HAWK" type="a-f-A-M-F-Q" time="2026-12-17T09:05:03.12Z" start="2026-12-17T09:04:58.12Z" stale="2026-12-17T09:07:03.12Z" how="m-g"><detail><takv /><contact callsign="Hawk &lt;1&gt;" /><uid vmf="x" /><track course="90.00" speed="12.35" /></detail><point lat="-35.3632610" lon="149.1652300" hae="603.00" ce="1.3" le="9999999.0" /></event>')
    expect(cotXml(e!, true).split('\n').slice(1, 4)).toEqual(['<event', '  version="2.0"', '  uid="HAWK"'])
    expect(cotXml(new CotRound().build([v()], { ...settings, details: false }, now, () => 0)[0]!, false)).toContain('uid="HAWK"')
  })
  it('leaves out what is no vehicle, has no position, is played back or silent', () => {
    expect(new CotRound().build([v({ autopilot: 8 }), v({ playback: true }), v({ lat: 0, lng: 0 }), v({ lastPacket: now - 10_001 })], settings, now, () => 0)).toEqual([])
  })
  it('ends a track that is gone, twice, and one whose UID changed', () => {
    const r = new CotRound()
    r.build([v()], settings, now, () => 0)
    const [ended, live] = r.build([v()], { ...settings, rows: [] }, now + 10_000, () => 0)
    expect([ended!.uid, ended!.stale === ended!.time, live!.uid]).toEqual(['HAWK', true, 'NOsysid1'])
    expect(r.build([], settings, now + 20_000, () => 0).map((e) => e.uid)).toEqual(['HAWK', 'NOsysid1'])
    expect(r.build([], settings, now + 30_000, () => 0).map((e) => e.uid)).toEqual(['NOsysid1'])
    expect(r.build([], settings, now + 40_000, () => 0)).toEqual([])
    r.build([v()], settings, now, () => 0)
    expect(r.expireAll(now).map((e) => e.uid)).toEqual(['HAWK'])
  })
})
