import { mkdir, stat, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, resize, shot, test } from './app.ts'

/** A 256 pixel tile of one color with a darker edge. */
function tile(r: number, g: number, b: number): Buffer {
  const size = 256
  const raw = Buffer.alloc((size * 3 + 1) * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) raw.set(x < 2 || y < 2 ? [20, 20, 20] : [r, g, b], y * (size * 3 + 1) + 1 + x * 3)
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(size, 0)
  head.writeUInt32BE(size, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const capabilities = `<?xml version="1.0"?><WMT_MS_Capabilities version="1.1.1"><Capability><Request><GetMap><Format>image/png</Format></GetMap></Request>
  <Layer><Title>All</Title><SRS>EPSG:4326</SRS><Layer><Name>roads</Name><Title>Roads</Title></Layer><Layer><Name>relief</Name><Title>Relief</Title></Layer></Layer></Capability></WMT_MS_Capabilities>`

let server: Server
let base = ''
const asked: string[] = []
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? ''
    asked.push(url)
    const m = /^\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(url)
    if (url.startsWith('/wms') && url.includes('GetCapabilities')) res.end(capabilities)
    else if (m || url.startsWith('/wms')) res.end(m ? tile(60 + (Number(m[2]) % 4) * 30, 90 + (Number(m[3]) % 4) * 30, 80) : tile(120, 60, 60))
    else res.writeHead(404).end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => void server.close())
test.beforeEach(() => { asked.length = 0 })
// the only server there is, is the one above: nothing here shows a map or terrain that would come from the internet
test.use({ settings: { offline: 'False', MapType: 'NoMap', maplast_lat: '-35.363261', maplast_lng: '149.16523', maplast_zoom: '14' }, query: 'fake=1' })

const openTool = async (page: Page, name: string) => {
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByRole('combobox', { name: 'Search everything' }).fill(name)
  await page.getByRole('dialog', { name: 'Search everything' }).getByRole('option', { name: new RegExp(`^${name}`) }).first().click()
}
const answerFiles = (app: ElectronApplication, path: string) => app.evaluate(({ dialog }, p) => {
  dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: p })
  dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [p] })
}, path)
const useCustom = async (page: Page) => {
  await openTool(page, 'Map Type')
  const type = page.getByRole('dialog', { name: 'Map Type' })
  await type.getByRole('button', { name: 'Set up Custom' }).click()
  const custom = page.getByRole('dialog', { name: 'Custom Map' })
  await custom.getByRole('textbox', { name: 'Tile address' }).fill('nonsense')
  await custom.getByRole('button', { name: 'Save' }).click()
  await expect(custom.getByText(/starts with http/)).toBeVisible()
  await custom.getByRole('textbox', { name: 'Tile address' }).fill(`${base}/{z}/{x}/{y}.png`)
  await custom.getByRole('button', { name: 'Save' }).click()
  await expect(custom).toHaveCount(0)
  await expect(type.getByText('set up', { exact: true })).toBeVisible()
  await type.getByRole('combobox', { name: 'Map type' }).click()
  await page.getByRole('option', { name: /^Custom/ }).click()
  await expect.poll(() => asked.filter((u) => u.endsWith('.png')).length).toBeGreaterThan(2)
  await type.getByRole('button', { name: 'Close' }).click()
}

test('an area is picked with Alt, downloaded, exported, deleted and imported again', async ({ started: { page, app, userData } }) => {
  await resize(page, 1440, 900)
  await useCustom(page)
  const map = (await page.getByRole('application', { name: 'Map' }).boundingBox())!
  const [x, y] = [map.x + map.width * 0.72, map.y + map.height * 0.5]
  await page.keyboard.down('Alt')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y + 60, { steps: 4 })
  await page.mouse.move(x + 160, y + 130, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Alt')
  const ask = page.getByRole('dialog', { name: 'Download map area' })
  await expect(ask.getByRole('textbox', { name: 'Name' })).toHaveValue(/^Area -27\.\d{4}, 153\.\d{4}$/)
  await ask.getByRole('textbox', { name: 'Name' }).fill('Field')
  for (const [name, zoom] of [['Highest zoom', '16'], ['Lowest zoom', '12']] as const) {
    const box = ask.getByRole('spinbutton', { name }).or(ask.getByRole('textbox', { name }))
    await box.fill(zoom)
    await box.press('Tab')
  }
  await expect(ask.getByText(/^Estimated: \d+ tiles, about/)).toBeVisible()
  await shot(page, 'maps-download')
  await ask.getByRole('button', { name: 'Download' }).click()

  const win = page.getByRole('dialog', { name: 'Offline Maps', exact: true })
  const row = win.getByRole('row', { name: /Field/ })
  await expect(row).toContainText('100%')
  await expect(row).toContainText('12-16')
  await expect(win.getByText(/^1 area {2}· {2}the whole tile cache holds/)).toBeVisible()
  await expect.poll(() => win.locator('.preview img').evaluateAll((all) => all.length > 0 && all.every((i) => (i as HTMLImageElement).naturalWidth === 256))).toBe(true)
  await shot(page, 'maps-offline')

  const pack = join(userData, 'field.mappack')
  await answerFiles(app, pack)
  await win.getByRole('button', { name: 'Export…' }).click()
  await page.getByText(/^Exported 1 area to/).waitFor()
  await page.keyboard.press('Escape')
  expect((await stat(pack)).size).toBeGreaterThan(1000)

  await win.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('button', { name: 'Delete Tiles Too' }).click()
  await expect(win.getByText('No offline map areas yet')).toBeVisible()

  await win.getByRole('button', { name: 'Import…' }).click()
  const importing = page.getByRole('dialog', { name: 'Import offline maps' })
  await expect(importing).toContainText('Field  (Custom, zoom 12–16)')
  await importing.getByRole('button', { name: 'Import' }).click()
  await page.getByText(/^\d+ tiles copied, \d+ were already present/).waitFor()
  await page.keyboard.press('Escape')
  await expect(row).toContainText('100%')
  await expect(win.getByText('Imported from field.mappack')).toBeVisible()
  await win.getByRole('button', { name: 'Rename' }).click()
  await page.getByRole('textbox', { name: 'Name:' }).fill('Paddock')
  await page.getByRole('dialog', { name: 'Rename area' }).getByRole('button', { name: 'Rename' }).click()
  await expect(win.getByRole('row', { name: /Paddock/ })).toBeVisible()

  // TP's Ctrl+X
  await win.getByRole('button', { name: 'Close' }).click()
  await page.keyboard.press('ControlOrMeta+x')
  const cache = page.getByRole('dialog', { name: 'Map Cache' })
  await expect(cache.getByText('Custom', { exact: true })).toBeVisible()
  const last = (await cache.getByRole('button', { name: 'Remove All: Custom' }).boundingBox())!
  const frame = (await cache.boundingBox())!
  expect(last.x + last.width).toBeLessThan(frame.x + frame.width)
  await shot(page, 'maps-cache')
  await cache.getByRole('button', { name: 'Remove All: Custom' }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(cache.getByText(/^Removed \d+ images$/)).toBeVisible()

  // what it looks like in the other theme and on a small window
  await cache.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Use the light theme' }).click()
  await resize(page, 900, 640)
  await openTool(page, 'Offline Maps')
  await expect(win.getByRole('row', { name: /Paddock/ })).toBeVisible()
  await shot(page, 'maps-offline-light-narrow')
})

test('a WMS server is asked for its layers, and the chosen one is shown', async ({ started: { page } }) => {
  await openTool(page, 'Map Type')
  const type = page.getByRole('dialog', { name: 'Map Type' })
  await type.getByRole('combobox', { name: 'Map type' }).click()
  await page.getByRole('option', { name: /^WMS Custom/ }).click()
  const wms = page.getByRole('dialog', { name: 'WMS Server' })
  const url = wms.getByRole('textbox', { name: 'Enter the WMS server URL' })
  await url.fill(`${base}/nothing`)
  await wms.getByRole('button', { name: 'Get Layers' }).click()
  await expect(wms.getByText(/Failed to make WMS Server request: 404/)).toBeVisible()
  await expect(wms.getByRole('button', { name: 'Use This Layer' })).toBeDisabled()
  await url.fill(`${base}/wms`)
  await wms.getByRole('button', { name: 'Get Layers' }).click()
  await wms.getByRole('combobox', { name: 'Layer' }).click()
  await page.getByRole('option', { name: /^Relief/ }).click()
  await shot(page, 'maps-wms')
  await wms.getByRole('button', { name: 'Use This Layer' }).click()
  await expect.poll(() => asked.some((u) => u.includes('layers=relief') && u.includes('REQUEST=GetMap'))).toBe(true)
  await expect(type.getByRole('combobox', { name: 'Map type' })).toContainText('WMS Custom')
})

/** The least a GeoTIFF needs: one strip of 32-bit heights or an 8-bit picture, in degrees. */
function geoTiff(size: number, west: number, north: number, pixel: number, value: (x: number, y: number) => number, bits: 8 | 32 = 32): Buffer {
  const entries: [tag: number, type: number, count: number, value: number | Buffer][] = []
  const doubles = (...v: number[]) => Buffer.from(new Float64Array(v).buffer)
  const shorts = (...v: number[]) => Buffer.from(new Uint16Array(v).buffer)
  const values = Array.from({ length: size * size }, (_, i) => value(i % size, Math.floor(i / size)))
  const data = Buffer.from(bits === 8 ? Uint8Array.from(values).buffer : Float32Array.from(values).buffer)
  entries.push([256, 3, 1, size], [257, 3, 1, size], [258, 3, 1, bits], [259, 3, 1, 1], [262, 3, 1, 1], [273, 4, 1, data], [277, 3, 1, 1], [278, 3, 1, size], [279, 4, 1, data.length], [339, 3, 1, bits === 8 ? 1 : 3],
    [33550, 12, 3, doubles(pixel, pixel, 0)], [33922, 12, 6, doubles(0, 0, 0, west, north, 0)], [34735, 3, 16, shorts(1, 1, 0, 3, 1024, 0, 1, 2, 1025, 0, 1, 1, 2048, 0, 1, 4326)])
  const head = Buffer.alloc(8 + 2 + entries.length * 12 + 4)
  head.write('II*\0', 'latin1')
  head.writeUInt32LE(8, 4)
  head.writeUInt16LE(entries.length, 8)
  const tail: Buffer[] = []
  let at = head.length
  entries.forEach(([tag, type, count, value], i) => {
    const o = 10 + i * 12
    head.writeUInt16LE(tag, o)
    head.writeUInt16LE(type, o + 2)
    head.writeUInt32LE(count, o + 4)
    if (typeof value === 'number') return head.writeUInt32LE(value, o + 8)
    head.writeUInt32LE(at, o + 8)
    tail.push(value)
    at += value.length
  })
  return Buffer.concat([head, ...tail])
}

test.describe('a map that turns the app away', () => {
  test.use({ settings: { offline: 'True', MapType: 'OpenStreetMap' } })
  test('says so instead of staying empty', async ({ started: { page, app } }) => {
    await app.evaluate(({ protocol }) => {
      protocol.unhandle('tile')
      protocol.handle('tile', () => new Response('Error: OpenStreetMap blocks this app', { status: 502, headers: { 'Access-Control-Allow-Origin': '*' } }))
    })
    await page.reload()
    await expect(page.getByRole('status').filter({ hasText: 'OpenStreetMap blocks this app.' })).toBeVisible()
  })
})

test.describe('terrain', () => {
  // no heights from the internet either
  test.use({ settings: { offline: 'True', MapType: 'NoMap' } })
  test('a GeoTIFF of heights is found, and colors the terrain with the RF coverage over it', async ({ started: { page, userData } }) => {
    await resize(page, 1440, 900)
    await openTool(page, 'Loaded DEMs')
    const dems = page.getByRole('dialog', { name: 'Loaded DEMs' })
    await expect(dems.getByText('None are loaded')).toBeVisible()
    const folder = join(userData, 'TitanPlanner', 'srtm')
    await mkdir(folder, { recursive: true })
    // a hill as high as the vehicle, north-east of home
    await writeFile(join(folder, 'field.tif'), geoTiff(400, 153, -27.5, 0.0015, (x, y) => 12 + 90 * Math.exp(-((x - 225) ** 2 + (y - 173) ** 2) / 8) + Math.abs(y - 177) / 4))
    await writeFile(join(folder, 'broken.tif'), 'no picture')
    await dems.getByRole('button', { name: 'Scan Again' }).click()
    await expect(dems.getByRole('listitem')).toContainText(['field.tif'])
    await expect(dems.getByText('400 x 400')).toBeVisible()
    await expect(dems.getByText('broken.tif: Not a TIFF file')).toBeVisible()
    await shot(page, 'maps-dems')
    await dems.getByRole('button', { name: 'Close' }).click()

    // TP's Ctrl+W
    await page.keyboard.press('ControlOrMeta+w')
    const win = page.getByRole('dialog', { name: 'Propagation' })
    await win.getByRole('radio', { name: /Height of the ground/ }).check()
    await win.getByRole('checkbox', { name: 'Show the color scale' }).check()
    await win.getByRole('checkbox', { name: 'Show the RF coverage' }).check()
    await win.getByRole('checkbox', { name: 'Around home' }).check()
    await expect(page.getByRole('img', { name: /^Elevation, red \d+ m to pink \d+ m$/ })).toBeVisible()
    await page.waitForTimeout(1500)
    await shot(page, 'maps-propagation')
    await win.getByRole('radio', { name: /Height above the ground/ }).check()
    await expect(page.getByRole('img', { name: /^Clearance, red 0 to pink/ })).toBeVisible()
    await page.waitForTimeout(500)
    await shot(page, 'maps-clearance')
  })

  test('tiles and GeoTIFF pictures from a folder become maps', async ({ started: { page, app, userData } }) => {
    // the tile that home is in
    const [x, y] = [15170, 9508]
    const status = (provider: string) => page.evaluate(async (u) => (await fetch(u)).status, `tile://${encodeURIComponent(provider)}/14/${x}/${y}`)
    const tiles = join(userData, 'mytiles')
    await mkdir(join(tiles, '14', String(y)), { recursive: true })
    await writeFile(join(tiles, '14', String(y), `${x}.png`), tile(90, 140, 200))
    await answerFiles(app, tiles)
    await openTool(page, 'Import Map Tiles')
    await expect(page.getByText(/^1 tile copied, zoom 14\./)).toBeVisible()
    await page.getByRole('button', { name: 'Show It' }).click()
    expect(await status('Custom')).toBe(200)

    const pictures = join(userData, 'pictures')
    await mkdir(pictures)
    await writeFile(join(pictures, 'ortho.tif'), geoTiff(200, 153.3, -27.74, 0.0003, (a, b) => ((a >> 4) + (b >> 4)) % 2 ? 220 : 90, 8))
    await answerFiles(app, pictures)
    expect(await status('GDAL Custom')).toBe(404)
    await openTool(page, 'Custom GDAL Imagery')
    const win = page.getByRole('dialog', { name: 'Custom GDAL Imagery' }).first()
    await win.getByRole('button', { name: 'Choose Folder…' }).click()
    await expect(page.getByText(/^1 picture for the map, and 0 files of terrain heights\./)).toBeVisible()
    await page.getByRole('button', { name: 'OK' }).click()
    await win.getByRole('button', { name: 'Show This Map' }).click()
    expect(await status('GDAL Custom')).toBe(200)
    await win.getByRole('button', { name: 'Close' }).click()
    await page.waitForTimeout(800)
    await shot(page, 'maps-gdal')
  })
})

/** Pixels of the picked area's outline (#4FC3F7) in a strip of the page. */
const outline = async (page: Page, clip: { x: number; y: number; width: number; height: number }) => {
  const png = (await page.screenshot({ clip })).toString('base64')
  return page.evaluate(async (data) => {
    const img = new Image()
    img.src = `data:image/png;base64,${data}`
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0)
    const px = g.getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i]! - 0x4f) < 48 && Math.abs(px[i + 1]! - 0xc3) < 48 && Math.abs(px[i + 2]! - 0xf7) < 48) n++
    return n
  }, png)
}

test('closing Offline Maps drops the area picked on the map', async ({ started: { page } }) => {
  await resize(page, 1440, 900)
  const map = (await page.getByRole('application', { name: 'Map' }).boundingBox())!
  const [x, y] = [map.x + map.width * 0.15, map.y + map.height * 0.55]
  await page.keyboard.down('Alt')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 100, y + 80, { steps: 4 })
  await page.mouse.move(x + 200, y + 150, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Alt')
  const ask = page.getByRole('dialog', { name: 'Download map area' })
  await ask.getByRole('button', { name: 'Cancel' }).click()
  const win = page.getByRole('dialog', { name: 'Offline Maps', exact: true })
  await expect(win).toBeVisible()
  // the bottom edge of the area, which moves over the screen as the map follows the vehicle
  const edge = { x: x + 40, y: y + 150 - 30, width: 120, height: 90 }
  await shot(page, 'maps-area-picked')
  await expect.poll(() => outline(page, edge)).toBeGreaterThan(100)
  await win.getByRole('button', { name: 'Close' }).click()
  await expect(win).toHaveCount(0)
  await expect.poll(() => outline(page, edge)).toBe(0)
})
