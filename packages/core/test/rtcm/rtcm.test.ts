import { describe, expect, it } from 'vitest'
import { fromBase64 } from '../../src/firmware/bytes.ts'
import { CorrectionStream, rtcmFragments } from '../../src/rtcm/corrections.ts'
import { ggaSentence, liveFix, NtripRefused, NtripResponse, ntripRequest, parseNtripUrl } from '../../src/rtcm/ntrip.ts'
import { formatBasePos, formatPositions, parseBasePos, parsePositions } from '../../src/rtcm/positions.ts'
import { ecefToLla, llaToEcef, messageType, observations, stationPosition } from '../../src/rtcm/rtcm3.ts'
import { fixedMode, readTimeMode, surveyInMode, ubx } from '../../src/rtcm/ubx.ts'
import { frame, Msm7, rtcm1005 } from './frames.ts'

const ascii = (s: string) => new TextEncoder().encode(s)
const names = (c: ReturnType<CorrectionStream['read']>) => c.map((x) => (x.kind === 'raw' ? `raw ${x.data.length}` : x.name))

describe('RTCM 3', () => {
  it("reads the standard's own example of a station", () => {
    expect(messageType(rtcm1005)).toBe(1005)
    const at = stationPosition(rtcm1005)!
    const [x, y, z] = llaToEcef(at)
    expect(x).toBeCloseTo(1114104.5999, 3)
    expect(y).toBeCloseTo(-4850729.7108, 3)
    expect(z).toBeCloseTo(3975521.4643, 3)
  })
  it('turns positions around', () => {
    const at = ecefToLla(llaToEcef({ lat: -35.363261, lng: 149.165230, alt: 584.1 }))
    expect(at.lat).toBeCloseTo(-35.363261, 9)
    expect(at.lng).toBeCloseTo(149.16523, 9)
    expect(at.alt).toBeCloseTo(584.1, 3)
  })
  it('reads the satellites of an MSM7', () => {
    const o = observations(Msm7(1077, 123_000, [[3, 45], [17, 38.5], [30, 0]]))
    expect(o).toEqual({ system: 'G', epoch: 123_000, satellites: [{ prn: 3, snr: 45 }, { prn: 17, snr: 38 }, { prn: 30, snr: 0 }] })
    expect(observations(Msm7(1127, 1, [[5, 50]]))!.system).toBe('B')
    expect(observations(rtcm1005)).toBeUndefined()
  })
})
describe('what goes to the vehicles', () => {
  it('finds messages in any pieces, after noise, and drops damaged ones', () => {
    const msm = Msm7(1077, 1, [[3, 45]])
    const bad = Uint8Array.from(rtcm1005)
    bad[10]! ^= 1
    const all = Uint8Array.from([...rtcm1005, 0xd3, 0, 1, 7, ...bad, ...ubx(0x01, 0x3b, new Uint8Array(40)), ...ascii('$GPGGA,,,,,,0,,,,,,,,*66\r\n'), ...msm])
    for (const n of [1, 7, 500]) {
      const s = new CorrectionStream()
      const out: ReturnType<CorrectionStream['read']> = []
      for (let i = 0; i < all.length; i += n) out.push(...s.read(all.subarray(i, i + n)))
      expect(names(out).filter((x) => !x.startsWith('raw'))).toEqual(['RTCM 1005', 'UBX 013B', 'NMEA', 'RTCM 1077'])
      expect(out.filter((c) => c.kind === 'rtcm').map((c) => c.data)).toEqual([rtcm1005, msm])
    }
  })
  it('passes on what it does not know as it comes, at most 180 bytes at a time', () => {
    expect(names(new CorrectionStream().read(new Uint8Array(400)))).toEqual(['raw 180', 'raw 180', 'raw 40'])
  })
  it('fills GPS_RTCM_DATA as TP does', () => {
    const parts = (n: number, seq = 33) => rtcmFragments(new Uint8Array(n).fill(7), seq)?.map((p) => [p.flags, p.len])
    expect(parts(100)).toEqual([[8, 100]])
    expect(parts(180)).toEqual([[9, 180], [11, 0]])
    expect(parts(400)).toEqual([[9, 180], [11, 180], [13, 40]])
    expect(parts(720)).toEqual([[9, 180], [11, 180], [13, 180], [15, 180]])
    expect(parts(721)).toBeUndefined()
  })
})
describe('NTRIP', () => {
  it('takes addresses as people write them', () => {
    expect(parseNtripUrl('http://me@home:p@ss:word@rtk.example.net:2101/MOUNT 1')).toEqual({ host: 'rtk.example.net', port: 2101, tls: false, path: '/MOUNT%201', user: 'me@home', password: 'p@ss:word' })
    expect(parseNtripUrl('rtk.example.net/M')).toMatchObject({ port: 2101, tls: false, path: '/M' })
    expect(parseNtripUrl('https://rtk.example.net/M')).toMatchObject({ port: 443, tls: true })
    expect(() => parseNtripUrl('http://')).toThrow('Enter the address')
  })
  it('asks in both versions', () => {
    const t = parseNtripUrl('http://me:pw@h.example/M')
    expect(ntripRequest(t, false)).toBe(`GET /M HTTP/1.1\r\nHost: h.example:80\r\nNtrip-Version: Ntrip/2.0\r\nUser-Agent: NTRIP TitanPlanner/1.0\r\nAuthorization: Basic bWU6cHc=\r\nConnection: close\r\n\r\n`)
    expect(new TextDecoder().decode(fromBase64('bWU6cHc='))).toBe('me:pw')
    expect(ntripRequest(t, true)).toMatch(/^GET \/M HTTP\/1\.0\r\n/)
  })
  const t = parseNtripUrl('http://h.example:2101/M')
  it.each([1, 3, 1000])('gives the stream without its wrapping, %i bytes at a time', (n) => {
    for (const head of ['ICY 200 OK\r\n', 'ICY 200 OK\r\n\r\n', 'HTTP/1.1 200 OK\r\nContent-Type: gnss/data\r\n\r\n']) {
      const all = Uint8Array.from([...ascii(head), ...rtcm1005, ...rtcm1005])
      const r = new NtripResponse(t)
      const out: number[] = []
      for (let i = 0; i < all.length; i += n) out.push(...r.push(all.subarray(i, i + n)))
      expect([head, out]).toEqual([head, [...rtcm1005, ...rtcm1005]])
      expect(r.open).toBe(true)
    }
    const chunks = Uint8Array.from([...ascii('HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n19\r\n'), ...rtcm1005, ...ascii('\r\n19\r\n'), ...rtcm1005, ...ascii('\r\n0\r\n\r\n')])
    const r = new NtripResponse(t)
    const out: number[] = []
    for (let i = 0; i < chunks.length; i += n) out.push(...r.push(chunks.subarray(i, i + n)))
    expect(out).toEqual([...rtcm1005, ...rtcm1005])
    expect(r.ended).toBe(true)
  })
  it('says why a service refuses', () => {
    const said = (text: string) => {
      try {
        const r = new NtripResponse(t)
        r.push(ascii(text))
        r.close()
        return undefined
      } catch (e) {
        return [(e as NtripRefused).message, (e as NtripRefused).final]
      }
    }
    expect(said('HTTP/1.1 401 Unauthorized\r\n\r\n')).toEqual(["h.example didn't accept the user name or password: HTTP/1.1 401 Unauthorized", true])
    expect(said('SOURCETABLE 200 OK\r\n\r\nSTR;ONE;x\r\nSTR;TWO;x\r\nENDSOURCETABLE\r\n')).toEqual(['h.example has no mount point "M". It has ONE, TWO.', false])
    expect(said('220 smtp ready\r\n')).toEqual(['h.example refused: 220 smtp ready', false])
  })
  it('takes the position of the vehicle as it is now, once it has a fix', () => {
    const s = { gpsstatus: 6, lat: -35.36, lng: 149.16, altasl: 590, satcount: 17, gpshdop: 0.6 }
    expect(liveFix(s)).toEqual({ lat: -35.36, lng: 149.16, alt: 590, quality: 4, sats: 17, hdop: 0.6 })
    expect([liveFix({ ...s, gpsstatus: 1 }), liveFix({ ...s, lat: 0, lng: 0 })]).toEqual([undefined, undefined])
  })
  it("sends TP's GGA", () => {
    const s = ggaSentence({ lat: -35.363261, lng: 149.16523, alt: 584.12, quality: 4, sats: 9, hdop: 0.84 }, new Date(Date.UTC(2026, 0, 2, 3, 4, 5, 670)))
    expect(s).toMatch(/^\$GPGGA,030405\.67,3521\.80,S,14909\.91,E,4,09,0\.8,584\.12,M,0,M,0\.0,0\*[0-9A-F]{2}$/)
  })
})
it("sets a u-blox receiver's mode, and reads it again", () => {
  const payload = (b: Uint8Array) => b.subarray(6, -2)
  expect(readTimeMode(payload(surveyInMode(60, 2)))!.flags).toBe(1)
  const fixed = readTimeMode(payload(fixedMode({ lat: -35.3632614, lng: 149.1652301, alt: 584.123 })))!
  expect(fixed.flags & 0xff).toBe(2)
  expect(fixed.position!.lat).toBeCloseTo(-35.3632614, 7)
  expect(fixed.position!.alt).toBeCloseTo(584.123, 3)
})
it('keeps base positions in the file Titan Planner has', () => {
  const list = [{ lat: -27.7674012, lng: 153.3258203, alt: 12.4, name: 'Jacobs <Well> & field' }, { lat: 1, lng: 2, alt: 3, name: '' }]
  expect(parsePositions(formatPositions(list))).toEqual(list)
  expect(parsePositions(formatPositions([]))).toEqual([])
  expect(() => parsePositions('<html/>')).toThrow('not a list')
  expect(parseBasePos(formatBasePos(list[0]!))).toEqual(list[0])
  expect(parseBasePos('0,0,0,x')).toBeUndefined()
  expect(frame([1]).length).toBe(7)
})
