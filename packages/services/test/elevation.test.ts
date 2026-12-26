import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Elevation } from '../src/elevation/elevation.ts'
import { sight, terrainGrid } from '../src/elevation/grid.ts'
import { parseHeader } from '../src/elevation/dted.ts'
import { ascName, cellName, parseAsc, parseHgt, sampleAsc, sampleGrid, SRTM1_URL, SRTM3_URL } from '../src/elevation/srtm.ts'
import { ZipWriter } from '../src/zip.ts'
import { fakeFetch, hostWith, noFetch, put, tempDir } from './helpers.ts'
import { readFileSync } from 'node:fs'

/** An .hgt of 1201 x 1201, `height(column from the west, row from the north)`. */
function hgt(height: (x: number, y: number) => number): Buffer {
  const b = Buffer.alloc(1201 * 1201 * 2)
  for (let y = 0; y < 1201; y++) for (let x = 0; x < 1201; x++) b.writeInt16BE(height(x, y), (y * 1201 + x) * 2)
  return b
}
const service = (dir: string, fetch: typeof globalThis.fetch = noFetch, o = {}) => new Elevation(dir, fetch, new AbortController().signal, { gap: 0, ...o })

describe('SRTM', () => {
  it('names a cell by its south-west corner', () => {
    expect(cellName(34.17, -118.48)).toBe('N34W119.hgt')
    expect(cellName(-35.36, 149.16)).toBe('S36E149.hgt')
    expect(cellName(0, 0)).toBe('N00E000.hgt')
    expect(cellName(-0.5, -0.5)).toBe('S01W001.hgt')
    expect(cellName(NaN, 0)).toBeUndefined()
    expect(ascName(-35.36, 149.16)).toBe('srtm_66_20.asc')
  })
  it('interpolates between the four nearest heights', () => {
    // 10 m a column eastward, 1 m a row southward
    const g = parseHgt(hgt((x, y) => x * 10 + y))!
    // the south-west corner: column 0, the last row
    expect(sampleGrid(g, 10, 20)).toBe(1200)
    // column 0.5 from the west, 0.25 from the south: 5 + 1199.75
    expect(sampleGrid(g, 10 + 0.25 / 1200, 20 + 0.5 / 1200)).toBeCloseTo(1204.75, 6)
    // column 600, row 600 from the north
    expect(sampleGrid(g, 10.5, 20.5)).toBeCloseTo(6600, 6)
    // the north-east corner of the cell's own data
    expect(sampleGrid(g, 11 - 1e-9, 21 - 1e-9)).toBeCloseTo(12_000, 3)
  })
  it('works the four corners out by hand', () => {
    const h: Record<string, number> = { '0,1199': 100, '1,1199': 200, '0,1200': 10, '1,1200': 30 }
    const g = parseHgt(hgt((x, y) => h[`${x},${y}`] ?? 0))!
    // a quarter east and a half north: south 10 + 20/4 = 15, north 100 + 100/4 = 125, between them 70
    expect(sampleGrid(g, 0.5 / 1200, 0.25 / 1200)).toBeCloseTo(70, 9)
  })
  it('gives nothing where a height that counts is missing', () => {
    const g = parseHgt(hgt((x, y) => (x === 1 && y === 1200 ? -32768 : 50)))!
    expect(sampleGrid(g, 0.5 / 1200, 0.5 / 1200)).toBeNull()
    // on column 0 exactly the missing one has no weight
    expect(sampleGrid(g, 0.5 / 1200, 0)).toBe(50)
    expect(parseHgt(Buffer.alloc(1000))).toBeUndefined()
  })
  it('reads a five-degree ASCII grid without interpolating', () => {
    const g = parseAsc('ncols 5\nnrows 5\nxllcorner 145\nyllcorner -40\ncellsize 1\nNODATA_value -9999\n' +
      Array.from({ length: 5 }, (_, r) => Array.from({ length: 5 }, (_, c) => (r === 4 && c === 4 ? -9999 : r * 10 + c)).join(' ') + ' ').join('\n'))!
    // row 5 - 2, column 1
    expect(sampleAsc(g, -37.5, 146.5)).toBe(31)
    expect(sampleAsc(g, -38.5, 149.5)).toBeNull()
    expect(sampleAsc(g, -39.5, 146.5)).toBeNull()
  })
  it('reads a cell once for many points', async () => {
    const dir = tempDir()
    const file = put(join(dir, 'N10E020.hgt'), hgt((x) => x))
    const e = service(dir)
    expect(await e.at([{ lat: 10.5, lng: 20.5 }, { lat: 10.5, lng: 20.25 }])).toEqual([600, 300])
    writeFileSync(file, '')
    expect(await e.at([{ lat: 10.1, lng: 20.5 }])).toEqual([600])
  })
  it('drops the cells used longest ago', async () => {
    const dir = tempDir()
    for (const lng of ['020', '021', '022']) put(join(dir, `N10E${lng}.hgt`), hgt(() => Number(lng)))
    const e = service(dir, noFetch, { memory: 6_000_000 })
    for (const lng of [20.5, 21.5, 20.5, 22.5]) await e.at([{ lat: 10.5, lng }])
    expect(e.grids.keys).toEqual(['N10E020.hgt', 'N10E022.hgt'])
  })
})

it('SITL’s home is at the height of the ground there, and at 10 m where that isn’t known', async () => {
  const dataDir = tempDir()
  put(join(dataDir, 'srtm', 'N10E020.hgt'), hgt(() => 437))
  const { client } = hostWith(fakeFetch(() => new Response('', { status: 500 })).fetch, dataDir)
  expect(await client.call('sitl.homeAltitude', { lat: 10.5, lng: 20.5 })).toBe(437)
  expect(await client.call('sitl.homeAltitude', { lat: 45.5, lng: 20.5 })).toBe(10)
})

describe('SRTM downloads', () => {
  const cell = async (): Promise<Uint8Array<ArrayBuffer>> => {
    const file = join(tempDir(), 'c.zip')
    const zip = await ZipWriter.create(file)
    await zip.add('S36E149.hgt', hgt(() => 600), true)
    await zip.finish()
    return new Uint8Array(readFileSync(file))
  }
  const links = (...names: string[]) => new Response(names.map((n) => `<a href="${n}">${n}</a>`).join('\n'))
  it('reads a cell once for all the points that waited for it', async () => {
    const zip = await cell()
    const e = service(tempDir(), fakeFetch((url) => (url === SRTM1_URL ? links('S36E149.hgt.zip') : new Response(zip))).fetch)
    let read = 0
    const get = e.grids.get.bind(e.grids)
    e.grids.get = (key, load) => get(key, async () => {
      const g = await load()
      if (g && key === 'S36E149.hgt') read++
      return g
    })
    const heights = await Promise.all(Array.from({ length: 200 }, (_, i) => e.altitude(-35.5, 149.1 + i / 1000)))
    expect(heights.every((h) => h?.alt === 600)).toBe(true)
    expect(read).toBe(1)
  })
  it('looks in SRTM1, then in the SRTM3 folders, and unpacks the cell', async () => {
    const zip = await cell()
    const net = fakeFetch((url) => {
      if (url === SRTM1_URL) return links('../', 'N00E006.hgt.zip')
      if (url === SRTM3_URL) return links('../', 'Africa/', 'Australia/', 'Eurasia/')
      if (url.endsWith('/Australia/')) return links('S36E149.hgt.zip')
      return url.endsWith('.zip') ? new Response(zip) : links('N01E001.hgt.zip')
    })
    const dir = tempDir()
    const e = service(dir, net.fetch)
    const points = [{ lat: -35.36, lng: 149.16 }, { lat: -35.3, lng: 149.2 }]
    expect(await Promise.all([e.at(points), e.at(points)])).toEqual([[600, 600], [600, 600]])
    expect(net.urls).toEqual([SRTM1_URL, SRTM3_URL, `${SRTM3_URL}Africa/`, `${SRTM3_URL}Australia/`, `${SRTM3_URL}Australia/S36E149.hgt.zip`])
    // the zip goes; the lists stay for a week
    expect(readdirSync(dir).sort()).toEqual(['Africa', 'Australia', 'S36E149.hgt', 'SRTM1', 'SRTM3'])
  })
  it('takes a cell missing from complete lists for sea', async () => {
    const many = Array.from({ length: 4300 }, (_, i) => `X${i}.hgt.zip`)
    const net = fakeFetch((url) => url === SRTM3_URL ? links(...Array.from({ length: 8 }, (_, i) => `R${i}/`)) : links(...many))
    const e = service(tempDir(), net.fetch)
    expect(await e.altitude(0.5, 0.5)).toEqual({ alt: 0, source: 'Ocean' })
    const asked = net.urls.length
    expect(await e.at([{ lat: 0.1, lng: 0.1 }])).toEqual([0])
    expect(net.urls).toHaveLength(asked)
  })
  it('knows nothing when a list is short or the server is down, and waits before trying again', async () => {
    const short = fakeFetch((url) => (url === SRTM3_URL ? links('Africa/') : links('X.hgt.zip')))
    expect(await service(tempDir(), short.fetch).at([{ lat: 0.5, lng: 0.5 }])).toEqual([null])
    const down = fakeFetch(() => new Response('', { status: 500 }))
    const e = service(tempDir(), down.fetch)
    expect(await e.at([{ lat: 0.5, lng: 0.5 }])).toEqual([null])
    expect(await e.at([{ lat: 0.5, lng: 0.5 }])).toEqual([null])
    expect(down.urls).toHaveLength(1)
  })
  it('downloads nothing when offline', async () => {
    const net = fakeFetch(() => links())
    const e = service(tempDir(), net.fetch)
    e.cacheOnly = true
    expect(await e.at([{ lat: 0.5, lng: 0.5 }])).toEqual([null])
    expect(net.urls).toEqual([])
    expect(existsSync('SRTM1')).toBe(false)
  })
})

describe('DTED', () => {
  /** columns x rows of heights over one degree, as signed magnitude */
  function dted(columns: number, rows: number, height: (x: number, y: number) => number | null): Buffer {
    const tenths = (n: number) => String(36_000 / (n - 1)).padStart(4, '0')
    const head = Buffer.alloc(3428, ' ')
    head.write(`UHL10200000E0100000N${tenths(columns)}${tenths(rows)}`.padEnd(47) + `${String(columns).padStart(4, '0')}${String(rows).padStart(4, '0')}0`, 'latin1')
    const body = Array.from({ length: columns }, (_, x) => {
      const r = Buffer.alloc(12 + rows * 2)
      r[0] = 0xaa
      r.writeUInt16BE(x, 4)
      for (let y = 0; y < rows; y++) {
        const h = height(x, y)
        r.writeUInt16BE(h === null ? 0xffff : h < 0 ? 0x8000 | -h : h, 8 + y * 2)
      }
      return r
    })
    return Buffer.concat([head, ...body])
  }
  it('reads the header', () => {
    expect(parseHeader('x', dted(11, 21, () => 0).toString('latin1', 0, 80))).toEqual({ path: 'x', west: 20, south: 10, columns: 11, rows: 21, dx: 0.1, dy: 0.05 })
    expect(parseHeader('x', 'VOL'.padEnd(80))).toBeUndefined()
  })
  it('interpolates, in grids that are not square, below sea level, and up to the edge', async () => {
    const dir = tempDir()
    put(join(dir, 'sub/n10.dt1'), dted(11, 21, (x, y) => x * 10 - y))
    const e = service(dir)
    // column 5, row 2; half way between columns 0 and 1 on row 20; the far corner
    const got = await e.at([{ lat: 10.1, lng: 20.5 }, { lat: 11, lng: 20.05 }, { lat: 11, lng: 21 }, { lat: 11, lng: 20 }])
    for (const [i, want] of [48, -15, 80, -20].entries()) expect(got[i]).toBeCloseTo(want, 6)
  })
  it('comes before SRTM, the finest level first, and lets SRTM fill its gaps', async () => {
    const dir = tempDir()
    const own = tempDir()
    put(join(dir, 'N10E020.hgt'), hgt(() => 1))
    put(join(own, 'a.dt0'), dted(11, 11, () => 100))
    const e = service(dir)
    expect(await e.at([{ lat: 10.5, lng: 20.5 }])).toEqual([1])
    e.folders = [own]
    expect((await e.at([{ lat: 10.5, lng: 20.5 }]))[0]).toBeCloseTo(100, 9)
    put(join(own, 'a.dt2'), dted(11, 11, (x) => (x > 5 ? null : 200)))
    e.folders = [own]
    expect((await e.at([{ lat: 10.5, lng: 20.25 }]))[0]).toBeCloseTo(200, 9)
    expect((await e.at([{ lat: 10.5, lng: 20.95 }]))[0]).toBeCloseTo(100, 9)
  })
})

describe('propagation', () => {
  it('gives a grid of heights as the map shows them, without waiting for what is missing', async () => {
    const dir = tempDir()
    const e = service(dir, fakeFetch(() => new Response('', { status: 500 })).fetch)
    // 10 m a column eastward
    put(join(dir, 'N10E020.hgt'), hgt((x) => x * 10))
    const stop = new AbortController().signal
    const area = { west: 20.5, east: 21.5, south: 10.2, north: 10.6 }
    const g = await terrainGrid(e, area, 100, 40, stop)
    expect(g.loading).toBe(true)
    expect(g.heights).toHaveLength(4000)
    // column 10 is at 20.605 degrees
    expect(g.heights[20 * 100 + 10]).toBeCloseTo(0.605 * 12_000, 0)
    expect(g.heights[20 * 100 + 60]).toBeNaN()
    expect(await terrainGrid(e, { west: -180, east: 180, south: -80, north: 80 }, 10, 10, stop)).toMatchObject({ tooWide: true, loading: false })
  })
  it('works out a full circle of 10 km in good time, over real grids', async () => {
    const dir = tempDir()
    put(join(dir, 'N10E020.hgt'), hgt(() => 50))
    const start = performance.now()
    const r = await sight(service(dir), { home: { lat: 10.5, lng: 20.5, alt: 50 }, altitude: 150, antenna: 2, range: 10_000, clearance: 5, step: 1 }, new AbortController().signal)
    expect(r.outline).toHaveLength(361)
    expect(r.missing).toBe(false)
    expect(performance.now() - start).toBeLessThan(5000)
  })
})
