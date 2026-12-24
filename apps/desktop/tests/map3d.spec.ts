/** The 3D map in the real app: terrain from tiles and heights on disk, made here, and the made-up vehicles. Nothing from the internet. */
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import type { Page } from '@playwright/test'
import { ZipWriter } from '../../../packages/services/src/zip.ts'
import { expect, launch, resize, shot, test as base, type Started } from './app.ts'
import { pixels } from './seen.ts'

/** stores/fake.ts */
const home = { lat: -27.7654, lng: 153.3301 }
const PROVIDER = 'OpenStreetMap'
/** A folder that keeps the real tiles and heights: the tests over real ground run then, and only they */
const online = process.env['TPN_ONLINE']

/** A tile's picture: a checkerboard of greens, its border in a color of its zoom. */
function png(zoom: number): Buffer {
  const n = 256
  const raw = Buffer.alloc(n * (n * 3 + 1))
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const edge = x < 2 || y < 2
      const light = ((x >> 5) + (y >> 5)) % 2
      raw.set(edge ? [60 + zoom * 8, 90, 200 - zoom * 8] : [70 + light * 22 + (x >> 4), 104 + light * 26 + (y >> 4), 62 + light * 14], y * (n * 3 + 1) + 1 + x * 3)
    }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(n, 0)
  head.writeUInt32BE(n, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
/** Flat at 10 m by the home, hills of 600 m to the west and the north. SRTM3. */
function heights(): Buffer {
  const n = 1201
  const out = Buffer.alloc(n * n * 2)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const lat = -27 - y / (n - 1)
      const lng = 153 + x / (n - 1)
      const away = Math.hypot(lat - home.lat, lng - home.lng) * 111
      const hills = Math.max(0, away - 3) * 60 * (1 + Math.sin(lat * 260) * Math.cos(lng * 310))
      out.writeInt16BE(Math.round(10 + Math.min(600, hills)), (y * n + x) * 2)
    }
  return out
}
const srtm = async (userData: string): Promise<void> => {
  const folder = join(userData, 'TitanPlanner', 'srtm')
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'S28E153.hgt'), heights())
}
/** The pictures around home, as the cache has them in its folder and a .mappack under "tiles/". */
async function tiles(put: (path: string, picture: Buffer) => Promise<unknown>): Promise<void> {
  for (let z = 8; z <= 18; z++) {
    const k = 2 ** z
    const r = (home.lat * Math.PI) / 180
    const x = Math.floor(((home.lng + 180) / 360) * k)
    const y = Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * k)
    const picture = png(z)
    const reach = z < 12 ? 3 : 5
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) await put(`${PROVIDER}/${z}/${y + dy}/${x + dx}.jpg`, picture)
  }
}
async function land(userData: string): Promise<void> {
  await srtm(userData)
  await tiles(async (path, picture) => {
    const file = join(userData, 'TitanPlanner', 'tiles', path)
    await mkdir(join(file, '..'), { recursive: true })
    await writeFile(file, picture)
  })
}

const test = base.extend<{ look: Record<string, string>; map: Started; pane: ReturnType<Page['getByRole']> }>({
  look: [{}, { option: true }],
  map: async ({ look, query }, use) => {
    const userData = await mkdtemp(join(tmpdir(), 'tpn-e2e-'))
    await writeFile(join(userData, 'settings.json'), JSON.stringify({
      offline: 'True', always_fullscreen: 'False', MainMaximised: 'Normal', MainWidth: '1440', MainHeight: '900', MapType: PROVIDER, map3d_stats_for_nerds: 'True', map3d_camera_dist: '3', map3d_camera_height: '0.8', ...look,
    }))
    if (online) {
      await mkdir(online, { recursive: true })
      await symlink(online, join(userData, 'TitanPlanner'), 'junction')
    } else await land(userData)
    const app = await launch(userData, query)
    const problems: string[] = []
    app.page.on('console', (m) => (m.type() === 'error' || /THREE|WebGL/.test(m.text())) && problems.push(m.text()))
    app.page.on('pageerror', (e) => problems.push(String(e)))
    try {
      await app.page.locator('.app').waitFor()
      await resize(app.page, 1440, 900)
      await use(app)
    } finally {
      await app.stop().finally(() => rm(userData, { recursive: true, force: true }))
    }
    expect.soft(problems.filter((p) => /Content Security|THREE|WebGL|GL_|Worker|Cannot read|is not a|map3d/.test(p) && !/Context (Lost|Restored)/.test(p))).toEqual([])
  },
  pane: async ({ map: { page } }, use) => {
    const tab = page.getByRole('tab', { name: '3D Map', exact: true })
    await page.getByRole('tab', { name: 'Dashboard' }).waitFor()
    if (!(await page.getByRole('group', { name: '3D Map', exact: true }).isVisible())) await tab.click()
    await use(page.getByRole('group', { name: '3D Map', exact: true }))
  },
})
test.use({ query: 'fake=3' })
test.setTimeout(90_000)

const fact = async (pane: ReturnType<Page['getByRole']>, name: string): Promise<string> =>
  pane.locator(`dt:text-is("${name}") + dd`).innerText()
const settled = async (pane: ReturnType<Page['getByRole']>) => {
  await expect.poll(() => fact(pane, 'Loaded').then((t) => parseInt(t)), { timeout: 30_000 }).toBeGreaterThan(20)
  await expect.poll(() => fact(pane, 'Queue'), { timeout: 30_000 }).toContain('idle')
}

test('shows the terrain, the vehicles and the mission, from what is on disk', async ({ map: { page }, pane }) => {
  await settled(pane)
  expect(await fact(pane, 'Elevation')).toBe('SRTM ready')
  expect(await fact(pane, 'Camera')).toBe('Chase, vehicle connected')
  expect(await fact(pane, 'Health')).toMatch(/^0 failed/)
  expect(await fact(pane, 'Zooms')).toMatch(/1[78]:/)
  await page.waitForTimeout(3000)
  await shot(page, 'map3d')
  const canvas = pane.locator('canvas').first()
  const r = (await canvas.boundingBox())!
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
  await page.mouse.down()
  await page.mouse.move(r.x + r.width / 2 + 120, r.y + r.height / 2 + 200, { steps: 8 })
  await page.mouse.up()
  await page.mouse.wheel(0, 4000)
  await page.waitForTimeout(800)
  await shot(page, 'map3d-dragged')
  await pane.getByRole('radio', { name: 'FPV' }).click()
  await expect.poll(() => fact(pane, 'Camera')).toBe('FPV, vehicle connected')
  await page.keyboard.press('Alt+h')
  await page.waitForTimeout(800)
  await shot(page, 'map3d-fpv-hud')
  await page.keyboard.press('Alt+h')
  await pane.getByRole('radio', { name: 'Chase' }).click()
  await expect.poll(() => fact(pane, 'Camera')).toBe('Chase, vehicle connected')
  await expect(pane.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio')).toHaveCount(2)
})

test('Alt+F looks from the vehicle and back, and the camera is where it was left when the app starts again', async ({ map, pane }) => {
  const { page, userData } = map
  await settled(pane)
  const camera = () => fact(pane, 'Camera')
  await page.keyboard.press('Alt+f')
  await expect.poll(camera).toBe('FPV, vehicle connected')
  await page.keyboard.press('Alt+f')
  await expect.poll(camera).toBe('Chase, vehicle connected')
  const r = (await pane.locator('canvas').first().boundingBox())!
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
  await page.mouse.wheel(0, 1200)
  await page.waitForTimeout(500)
  const saved = async () => JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, string>
  expect((await saved())['map3d_camera_dist']).toBe('3')
  // closed with its tab
  await page.getByRole('tab', { name: 'Messages', exact: true }).click()
  await expect.poll(async () => Number((await saved())['map3d_camera_dist'])).toBeGreaterThan(4)
  const left = await saved()
  await map.stop()
  const again = await launch(userData, 'fake=3')
  try {
    const there = again.page.getByRole('group', { name: '3D Map', exact: true })
    await again.page.getByRole('tab', { name: '3D Map', exact: true }).click()
    await there.getByRole('button', { name: '3D Map Settings' }).click()
    const dialog = again.page.getByRole('dialog', { name: '3D Map Settings' })
    await expect.poll(async () => Number(await dialog.getByRole('spinbutton', { name: 'Camera Dist' }).inputValue())).toBeCloseTo(Number(left['map3d_camera_dist']), 1)
  } finally {
    await again.stop()
  }
})

test.describe('in a window of its own', () => {
  test.use({ query: 'fake=3&view=window:map3d', look: { map3d_camera_dist: '90', map3d_camera_height: '35', map3d_camera_angle: '100', map3d_mav_scale: '10', map3d_stats_for_nerds: 'False', map3d_show_trail: 'True' } })
  test('the mission, the trail and the other vehicles; light and narrow', async ({ map: { page } }) => {
    const pane = page.getByRole('group', { name: '3D Map', exact: true })
    await expect(pane).toBeVisible()
    await page.waitForTimeout(9000)
    await shot(page, 'map3d-window')
    await page.evaluate(() => { document.documentElement.dataset['theme'] = 'light' })
    await pane.getByRole('button', { name: '3D Map Settings' }).click()
    const dialog = page.getByRole('dialog', { name: '3D Map Settings' })
    await expect(dialog).toBeVisible()
    await shot(page, 'map3d-settings-light')
    await resize(page, 420, 800)
    await shot(page, 'map3d-settings-narrow')
    await resize(page, 1440, 900)
    await expect(dialog.getByRole('spinbutton', { name: 'Camera Dist' })).toHaveValue('90')
    await dialog.getByText('FPV Mode').click()
    await expect(dialog.getByRole('spinbutton', { name: 'Camera Dist' })).toBeDisabled()
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(pane.getByRole('radio', { name: 'FPV' })).toBeChecked()
    await resize(page, 420, 800)
    await shot(page, 'map3d-narrow')
    await resize(page, 1440, 900)
    await page.keyboard.press('Alt+f')
    await expect(pane.getByRole('radio', { name: 'Chase' })).toBeChecked()
    await pane.getByRole('button', { name: '3D Map Settings' }).click()
    await dialog.getByRole('button', { name: 'Reset' }).click()
    await expect(dialog).toBeHidden()
    await pane.getByRole('button', { name: '3D Map Settings' }).click()
    await expect(dialog.getByRole('spinbutton', { name: 'Camera Dist' })).toHaveValue('0.8')
    await expect(dialog.getByRole('checkbox', { name: 'Flight Path Trail' })).not.toBeChecked()
  })
})

test.describe('in the Recon theme', () => {
  test.use({ query: 'fake=3&view=window:map3d', look: { ui_theme_id: 'recon', map3d_camera_dist: '90', map3d_camera_height: '35', map3d_camera_angle: '100', map3d_stats_for_nerds: 'False' } })
  test('the ground is toned down as the 2D maps are, and what is drawn over it is not', async ({ map: { page } }) => {
    const canvas = page.getByRole('group', { name: '3D Map', exact: true }).locator('canvas').first()
    // the light squares of the made tiles, as the theme's tone leaves them; and as they are
    await expect.poll(() => pixels(page, canvas, [80, 95, 70], 8), { timeout: 30_000 }).toBeGreaterThan(5000)
    expect(await pixels(page, canvas, [100, 138, 76], 8)).toBeLessThan(200)
    // the next waypoint's leg
    expect(await pixels(page, canvas, [200, 240, 49], 24)).toBeGreaterThan(20)
    await shot(page, 'map3d-recon')
  })
})

/** Counts what is drawn in the 3D map's canvas, also while it is hidden */
const countDraws = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { draws: number }
  w.draws = 0
  const gl = document.querySelector<HTMLCanvasElement>('.m3d canvas')!.getContext('webgl2')!
  const clear = gl.clear.bind(gl)
  gl.clear = (mask) => {
    w.draws++
    clear(mask)
  }
})
const draws = async (page: Page, ms: number): Promise<number> => page.evaluate(async (wait) => {
  const w = window as unknown as { draws: number }
  const before = w.draws
  await new Promise((r) => setTimeout(r, wait))
  return w.draws - before
}, ms)

test('draws nothing while its tab is hidden, and comes back from a lost graphics context', async ({ map: { page }, pane }) => {
  await settled(pane)
  await countDraws(page)
  expect(await draws(page, 1000)).toBeGreaterThan(20)
  await page.getByRole('tab', { name: 'Messages', exact: true }).click()
  await expect(pane).toBeHidden()
  expect(await draws(page, 1500)).toBe(0)
  await page.getByRole('tab', { name: '3D Map', exact: true }).click()
  await expect(pane).toBeVisible()
  expect(await draws(page, 1000)).toBeGreaterThan(20)

  await page.evaluate(() => {
    const ext = document.querySelector<HTMLCanvasElement>('.m3d canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
    ext.loseContext()
    setTimeout(() => ext.restoreContext(), 500)
  })
  await page.waitForTimeout(1500)
  await settled(pane)
  await expect.poll(() => fact(pane, 'Tiles').then((t) => parseInt(t))).toBeGreaterThan(10)
  await page.waitForTimeout(1000)
  await shot(page, 'map3d-restored')
})

test.describe('with an aircraft near', () => {
  test.use({ query: 'fake=1&traffic=1&view=window:map3d', look: { enableadsb: 'True', map3d_camera_dist: '20', map3d_camera_height: '5', map3d_stats_for_nerds: 'False' } })
  test('the aircraft is there, and its facts under the mouse', async ({ map: { page } }) => {
    const pane = page.getByRole('group', { name: '3D Map', exact: true })
    await expect(pane).toBeVisible()
    await page.waitForTimeout(2500)
    const tip = pane.getByRole('tooltip')
    const look = async (): Promise<boolean> => {
      for (let y = 80; y < 600; y += 30)
        for (let x = 30; x < 1410; x += 30) {
          await page.mouse.move(x, y)
          if (await tip.isVisible()) return true
        }
      return false
    }
    let found = false
    // where it isn't in view the camera goes round, a quarter at a time
    for (let i = 0; i < 4 && !found; i++) {
      found = await look()
      if (found) break
      await page.mouse.move(720, 700)
      await page.mouse.down()
      await page.mouse.move(1080, 700, { steps: 4 })
      await page.mouse.up()
    }
    expect(found).toBe(true)
    await expect(tip).toContainText('VOZ123')
    await shot(page, 'map3d-traffic')
  })
})

test.describe('with a fence, a rally point and a POI', () => {
  test.use({
    query: 'fake=1&fence=1&view=window:map3d',
    look: { map3d_camera_dist: '300', map3d_camera_height: '150', map3d_stats_for_nerds: 'False', 'poi.txt': `${home.lat + 0.0006}\t${home.lng}\tMast\t#FF8800\r\n` },
  })
  test('they are drawn, and say what they are under the mouse', async ({ map: { page } }) => {
    const pane = page.getByRole('group', { name: '3D Map', exact: true })
    await expect(pane).toBeVisible()
    await page.waitForTimeout(3000)
    await shot(page, 'map3d-fence')
    const canvas = (await pane.locator('canvas').first().boundingBox())!
    // the pointer goes over the picture in the page itself: a move of the mouse from here takes ten times as long
    const seen = await page.evaluate(async ({ x, y, width, height }) => {
      const found = new Set<string>(), over = document.querySelector('.m3d canvas')!
      for (let v = 10; v < height; v += 8)
        for (let u = 10; u < width; u += 8) {
          over.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x + u, clientY: y + v }))
          if (u % 160 === 10) await new Promise((r) => setTimeout(r))
          const text = document.querySelector<HTMLElement>('.m3d [role="tooltip"]')?.innerText
          if (text) found.add(text)
        }
      return [...found]
    }, canvas)
    expect(seen.sort()).toEqual(['Mast', 'Rally point 1\nAlt: 60 m'])
  })
})

test.describe('without a vehicle', () => {
  test.use({ query: '', look: { maplast_lat: String(home.lat), maplast_lng: String(home.lng) } })
  test('shows the 2D map\'s place, and rests', async ({ map: { page }, pane }) => {
    await settled(pane)
    expect(await fact(pane, 'Camera')).toBe('Free look, following 2D map')
    await shot(page, 'map3d-free')
    await pane.getByRole('button', { name: '3D Map Settings' }).click()
    const dialog = page.getByRole('dialog', { name: '3D Map Settings' })
    await dialog.getByText('Stats For Nerds').click()
    await dialog.getByRole('button', { name: 'Save' }).click()
    await page.waitForTimeout(3000)
    await countDraws(page)
    expect(await draws(page, 3000)).toBeLessThan(40)
  })
})

// By hand, as it needs the internet: TPN_ONLINE=<folder>. The frame rate over the Alps in a window of its own, the pictures from Google as in TP.
test.describe('over real ground', () => {
  test.skip(!online, 'needs the internet')
  test.use({ query: 'fake=3&view=window:map3d&home=46.0207,7.7491,1620', look: { offline: 'False', MapType: 'GoogleSatelliteMap' } })
  test('60 frames a second at 1440 by 900', async ({ map: { page } }) => {
    const pane = page.getByRole('group', { name: '3D Map', exact: true })
    const first = performance.now()
    await expect.poll(() => fact(pane, 'Zooms'), { timeout: 60_000 }).toMatch(/1[789]:/)
    console.log('fine ground after', Math.round(performance.now() - first), 'ms')
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(1000)
      if (i % 5 === 4) console.log((await pane.getByRole('region', { name: 'Stats For Nerds' }).innerText()).replaceAll('\n', ' | '))
      if (i === 4) await shot(page, 'map3d-alps')
    }
    await shot(page, 'map3d-alps-later')
    const [average] = (await fact(pane, 'FPS')).split(' ')
    expect(Number(average)).toBeGreaterThan(55)
  })
})

base.describe('from a .mappack', () => {
  base.use({ query: 'fake=1', settings: { MapType: PROVIDER, map3d_stats_for_nerds: 'True', map3d_camera_height: '30', map3d_camera_dist: '30' } })
  base('its pictures are on the ground, without the internet', async ({ started: { app, page, userData } }) => {
    base.setTimeout(60_000)
    await srtm(userData)
    const pack = join(userData, 'field.mappack'), zip = await ZipWriter.create(pack)
    await tiles((path, picture) => zip.add(`tiles/${path}`, picture))
    await zip.finish()
    // not open under the map in a new install
    await page.getByRole('tab', { name: '3D Map', exact: true }).click()
    const pane = page.getByRole('group', { name: '3D Map', exact: true })
    await expect(pane).toBeVisible()
    const green = () => pixels(page, pane.locator('canvas').first(), [90, 125, 70], 30)
    expect(await green()).toBeLessThan(500)
    await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [p] }) }, pack)
    await page.keyboard.press('ControlOrMeta+k')
    await page.getByRole('combobox', { name: 'Search everything' }).fill('Offline Maps')
    await page.getByRole('option', { name: /^Offline Maps/ }).first().click()
    const win = page.getByRole('dialog', { name: 'Offline Maps', exact: true })
    await win.getByRole('button', { name: 'Import…' }).click()
    await page.getByRole('dialog', { name: 'Import offline maps' }).getByRole('button', { name: 'Import' }).click()
    await expect(page.getByText(/^1,?\d{3} tiles copied, 0 were already present/)).toBeVisible({ timeout: 20_000 })
    await page.keyboard.press('Escape')
    await win.getByRole('button', { name: 'Close' }).click()
    await expect.poll(green, { timeout: 20_000 }).toBeGreaterThan(20_000)
    await shot(page, 'map3d-mappack')
  })
})
