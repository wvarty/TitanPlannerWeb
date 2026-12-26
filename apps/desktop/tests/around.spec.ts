/** What is around the vehicle: aircraft from a made-up feed, restrictions and airports from files, and what announces itself on the network. */
import { createServer as httpServer, type Server as HttpServer } from 'node:http'
import { createSocket } from 'node:dgram'
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { encodeV2 } from '@tpn/core/mavlink/frame.ts'
import { addLink, closedPort, expect, go, shot, test } from './app.ts'
import { path, pixels, theme } from './seen.ts'

test.use({ query: '' })
test.setTimeout(60_000)
const home = { lat: -27.7654, lng: 153.3301 }
const heartbeat = () => Buffer.from(encodeV2('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, { sysid: 1, compid: 1 }))
/** It hovers at home, 80 m up, its nose to the north. */
const position = () => Buffer.from(encodeV2('GLOBAL_POSITION_INT', { time_boot_ms: 1, lat: home.lat * 1e7, lon: home.lng * 1e7, alt: 92_000, relative_alt: 80_000, hdg: 0 }, { sysid: 1, compid: 1 }))
const attitude = () => Buffer.from(encodeV2('ATTITUDE', { time_boot_ms: 1, roll: 0, pitch: 0, yaw: 0 }, { sysid: 1, compid: 1 }))
const both = async (page: Page, name: string) => {
  for (const t of ['light', 'dark'] as const) {
    await theme(page, t)
    await shot(page, `${name}-${t}`)
  }
}
const middle = async (page: Page, name = 'Map') => {
  const b = (await page.getByRole('application', { name }).boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

test.describe('aircraft', () => {
  let feed: HttpServer, craft: Server, timer: NodeJS.Timeout
  const sockets = new Set<Socket>(), asked: string[] = []
  // where the airliner is, meters north of home; it flies east at 200 knots from when it is first asked for
  let north = 800, since = 0
  test.beforeAll(async () => {
    feed = httpServer((req, res) => {
      asked.push(req.url ?? '')
      since ||= Date.now()
      const east = ((Date.now() - since) / 1000) * 102.9 - 600
      res.setHeader('Content-Type', 'application/json').end(JSON.stringify({ now: Date.now(), ac: [{
        hex: '7c6b2f', flight: 'QFA451  ', t: 'B738', category: 'A3', squawk: '3421', alt_baro: 1000, gs: 200, track: 90, baro_rate: 0, seen_pos: 0,
        lat: home.lat + north / 111_320, lon: home.lng + east / (111_320 * Math.cos(home.lat / 57.2958)),
      }, { hex: 'bad' }] }))
    })
    craft = createServer((s) => { sockets.add(s.on('error', () => undefined).on('data', () => undefined)) })
    timer = setInterval(() => sockets.forEach((s) => s.write(Buffer.concat([heartbeat(), position(), attitude()]))), 200)
    for (const s of [feed, craft]) await new Promise<void>((done) => s.listen(0, '127.0.0.1', done))
  })
  test.afterAll(() => {
    clearInterval(timer)
    sockets.forEach((s) => s.destroy())
    craft.close()
    feed.close()
  })
  test.use({ settings: { maplast_lat: String(home.lat), maplast_lng: String(home.lng), maplast_zoom: '14', speechenable: 'True', speechadsbenabled: 'True' } })

  test('from a feed: drawn where they are, with their facts, what is said, and passed on by the web server', async ({ started: { page } }) => {
    await page.evaluate(() => {
      const said: string[] = ((globalThis as { said?: string[] }).said = [])
      speechSynthesis.speak = (u) => {
        said.push(u.text)
        setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent), 50)
      }
    })
    const said = () => page.evaluate(() => (globalThis as { said?: string[] }).said!.join('\n'))
    await page.getByRole('button', { name: 'Connection', exact: true }).click()
    await page.getByRole('button', { name: 'Connection Options…' }).click()
    await page.getByRole('checkbox', { name: 'Get the parameters when connecting' }).click()
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    await addLink(page, 'TCP', `127.0.0.1:${(craft.address() as AddressInfo).port}`)
    await expect(page.locator('.fly-where button.pill')).toContainText('-27.7654')
    const panel = page.getByRole('complementary', { name: 'Connection' })
    if (await panel.isVisible()) await page.getByRole('button', { name: /^Connection: / }).click()

    await page.getByRole('button', { name: '2D Map Settings' }).click()
    const set = page.getByRole('dialog', { name: '2D Map Settings' })
    await set.getByText('ADS-B traffic').click()
    const server = page.getByRole('dialog', { name: 'ADSB Server' })
    await server.getByRole('textbox').fill(`http://127.0.0.1:${(feed.address() as AddressInfo).port}/`)
    await server.getByRole('button', { name: 'OK' }).click()
    await expect(set.getByRole('checkbox', { name: 'ADS-B traffic' })).toBeChecked()
    await page.keyboard.press('Escape')
    await expect(set).toHaveCount(0)

    await expect.poll(() => asked.length).toBeGreaterThan(0)
    // around the vehicle, so many nautical miles
    expect(asked[0]).toBe('/v2/point/-27.7654/153.3301/100')
    // TP's circles around the vehicle are left out
    await expect(page.locator('.map').getByText('1 km', { exact: true })).toHaveCount(0)

    // 8.45 m a pixel: it is 95 above the vehicle, and comes by from the left
    const m = await middle(page), tip = page.getByRole('tooltip').filter({ hasText: 'QFA451' })
    await expect(async () => {
      for (let x = -80; x <= 200; x += 12) {
        await page.mouse.move(m.x + x, m.y - 95)
        if (await tip.isVisible()) return
      }
      throw new Error('No aircraft there')
    }).toPass({ timeout: 10_000 })
    const at = (await tip.boundingBox())!
    await page.mouse.click(at.x - 22, at.y + at.height / 2)
    // how far it is and how much higher, before all else
    await expect(tip.locator('.lead')).toHaveText(/^(\d+ m|1(\.\d)? km)\+213 m$/)
    await expect(tip.locator('.who')).toHaveText(/^QFA451B738 \//)
    await expect(tip.locator('.more')).toHaveText([/^Alt 305 m, 103 m\/s, \d+°$/, /^Climb [+-]\d+\.\d m\/s$/, 'Squawk 3421, ICAO 7C6B2F'])
    expect((await tip.boundingBox())!.height).toBeLessThan(110)
    await shot(page, 'adsb-tip')
    // between two answers of the feed, 3 s apart, it goes on evenly
    await page.mouse.move(m.x, m.y + 60)
    const way = await path(tip, 2000)
    expect(way.at(-1)!.x - way[0]!.x).toBeGreaterThan(12)
    expect(Math.max(...way.slice(1).map((p, i) => Math.abs(p.x - way[i]!.x)))).toBeLessThan(9)
    // it stays until it is closed: by its x, a press beside it, or Esc
    const keep = async () => {
      await expect(async () => {
        const to = (await tip.isVisible()) ? await tip.boundingBox() : null
        // past the middle of the map its facts are on its other side
        const left = to && await tip.evaluate((e) => e.style.marginRight !== '')
        if (to) await page.mouse.click(left ? to.x + to.width + 26 : to.x - 22, to.y + to.height / 2)
        else for (let x = -80; x <= 300 && !(await tip.isVisible()); x += 12) await page.mouse.move(m.x + x, m.y - 95)
        await expect(tip.getByRole('button', { name: 'Close QFA451' })).toBeVisible({ timeout: 300 })
      }).toPass({ timeout: 10_000 })
      await page.mouse.move(m.x, m.y + 60)
      await expect(tip).toBeVisible()
    }
    for (const close of [() => tip.getByRole('button', { name: 'Close QFA451' }).click(), () => page.mouse.click(m.x, m.y + 60), () => page.keyboard.press('Escape')]) {
      await close()
      await page.mouse.move(m.x, m.y + 70)
      await expect(tip).toHaveCount(0)
      await keep()
    }
    await page.keyboard.press('Escape')

    await expect.poll(said, { timeout: 15_000 }).toMatch(/descend NOW! descend NOW! Traffic \d+ O'Clock high/)
    north = 3000
    since = Date.now()
    await expect.poll(said, { timeout: 20_000 }).toMatch(/Traffic Close! 1[12] O'Clock high; descend;|Traffic Close! 12? O'Clock high; descend;/)

    const port = await closedPort()
    await page.keyboard.press('ControlOrMeta+f')
    const tools = page.getByRole('dialog', { name: 'Tools' })
    await tools.getByRole('textbox', { name: 'Search tools' }).fill('Web Server')
    await tools.getByRole('button', { name: /: Web Server$/ }).click()
    const web = page.getByRole('dialog', { name: 'Web Server', exact: true })
    await web.getByRole('spinbutton', { name: 'Port' }).fill(String(port))
    await page.keyboard.press('Tab')
    await web.getByRole('button', { name: /^(Start|Turn on)/i }).click()
    await expect.poll(async () => fetch(`http://127.0.0.1:${port}/adsb`).then((r) => r.json(), () => [])).toMatchObject([{ id: '7C6B2F', callsign: 'QFA451' }])
  })
})

test.describe('restrictions', () => {
  // beside Denver's airport, far from any vehicle
  const here = { lat: 39.8617, lng: -104.6731 }
  test.use({ settings: { maplast_lat: String(here.lat), maplast_lng: String(here.lng), maplast_zoom: '11', showairports: 'True' } })
  const square = ([dLat, dLng]: readonly [number, number]) => [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([a, b]) => ({ lat: here.lat + dLat + a! * 0.035, lng: here.lng + dLng + b! * 0.04 }))

  test('a person’s own no-fly zones, the FAA’s notices and the airports are on the map', async ({ started, relaunch }) => {
    const data = join(started.userData, 'TitanPlanner')
    await mkdir(join(data, 'NoFly'), { recursive: true })
    const ring = square([0, -0.19])
    await writeFile(join(data, 'NoFly', 'mine.kml'), `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Quarry</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${
      [...ring, ring[0]!].map((p) => `${p.lng},${p.lat},0`).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>`)
    const now = Date.now(), hour = 3_600_000
    const notice = (id: string, at: [number, number], start: number, end: number) => ({ id, modified: '1', detailed: true, areas: [{ points: square(at), windows: [{ start, end }] }] })
    await writeFile(join(data, 'ustfr.json'), JSON.stringify({ updated: now, notices: [
      notice('6/0001', [0, 0.19], now - hour, now + hour), notice('6/0002', [0.1, 0.19], now + hour, now + 2 * hour), notice('6/0003', [-0.1, 0.19], now - 2 * hour, now - hour),
    ] }))
    const { page } = await relaunch()
    const map = page.getByRole('application', { name: 'Map' })
    await expect.poll(() => pixels(page, map, [255, 0, 0], 40), { timeout: 15_000 }).toBeGreaterThan(100)
    const m = await middle(page), tip = page.getByRole('tooltip')
    // 256 * 2^11 pixels around the world
    const px = (256 * 2 ** 11) / 360, over = async (dLat: number, dLng: number) => {
      await page.mouse.move(m.x + dLng * px, m.y - (dLat * px) / Math.cos(here.lat / 57.2958))
      await page.mouse.move(m.x + dLng * px + 2, m.y - (dLat * px) / Math.cos(here.lat / 57.2958))
    }
    await over(0, 0)
    await expect(tip).toContainText('Denver International Airport')
    // on the airport only, not all over its circle
    await over(0.05, 0)
    await expect(tip).toHaveCount(0)
    // a file's zones are drawn and no more, as in Titan Planner
    const zones = () => pixels(page, map, [128, 0, 128], 30)
    expect(await zones()).toBeGreaterThan(100)
    await over(0, 0.19)
    await expect(tip).toContainText(/TFR 6\/0001\s*In effect\s*From .*\s*Until /)
    await both(page, 'airspace')
    await over(0.1, 0.19)
    await expect(tip).toContainText(/TFR 6\/0002\s*Scheduled/)
    // the one that is over is gone
    await over(-0.1, 0.19)
    await expect(tip).toHaveCount(0)

    // each by its setting
    await page.getByRole('button', { name: '2D Map Settings' }).click()
    const set = page.getByRole('dialog', { name: '2D Map Settings' })
    await expect(set).toContainText(/TFRs from the FAA at /)
    for (const name of ['Airports', 'No-fly zones', /^TFRs/]) await set.getByRole('checkbox', { name }).click({ force: true })
    await page.keyboard.press('Escape')
    await expect(set).toHaveCount(0)
    await expect.poll(zones).toBe(0)
    for (const lng of [0, 0.19]) {
      await over(0, lng)
      await page.waitForTimeout(150)
      await expect(tip).toHaveCount(0)
    }
    // PLAN has the airports always
    await go(page, 'PLAN')
    await page.getByRole('application', { name: 'Plan map' }).locator('canvas').first().waitFor()
    const p = await middle(page, 'Plan map')
    await expect(async () => {
      await page.mouse.move(p.x + 3, p.y)
      await page.mouse.move(p.x, p.y)
      await expect(tip).toContainText('Denver International Airport', { timeout: 500 })
    }).toPass({ timeout: 8000 })
  })
})

test.describe('on this network', () => {
  test.use({ env: { TPN_DISCOVER: '1' } })
  test('a vehicle and a camera that announce themselves are offered, and connected to when wanted', async ({ started: { page } }) => {
    interface Responder { publish(o: object): unknown; unpublishAll(cb: () => void): void; destroy(cb: () => void): void }
    const { Bonjour } = createRequire(join(import.meta.dirname, '../../../packages/transports/package.json'))('bonjour-service') as { Bonjour: new () => Responder }
    const there = new Bonjour()
    const craft = createSocket('udp4'), heard = { udp: 0, rtsp: '' }
    craft.on('message', (_, from) => {
      heard.udp++
      craft.send(heartbeat(), from.port, from.address)
    })
    await new Promise<void>((done) => craft.bind(0, done))
    const camera = createServer((s) => void s.on('error', () => undefined).on('data', (d) => {
      heard.rtsp += d.toString()
      s.end('RTSP/1.0 404 Not Found\r\nCSeq: 1\r\n\r\n')
    }))
    await new Promise<void>((done) => camera.listen(0, done))
    try {
      there.publish({ name: 'tpn-test quad', type: 'mavlink', protocol: 'udp', port: craft.address().port })
      there.publish({ name: 'tpn-test camera', type: 'rtsp', protocol: 'udp', port: (camera.address() as AddressInfo).port, txt: { path: 'main.264' } })
      const ask = page.getByRole('dialog').or(page.getByRole('alertdialog')).filter({ hasText: 'A Mavlink stream has been detected, tpn-test quad' })
      await expect(ask).toBeVisible({ timeout: 40_000 })
      // it is not connected to by itself
      expect(heard.udp).toBe(0)
      await ask.getByRole('button', { name: 'No', exact: true }).click()
      await page.getByRole('button', { name: 'Connection', exact: true }).click()
      await expect(page.getByText('Found on this network')).toBeVisible()
      await shot(page, 'network-found')
      await page.getByRole('button', { name: 'Connect to tpn-test quad' }).click()
      await expect.poll(() => heard.udp, { timeout: 10_000 }).toBeGreaterThan(0)
      await page.getByRole('button', { name: 'Cancel' }).click({ timeout: 3000 }).catch(() => undefined)
      await page.locator('dialog').getByRole('button', { name: 'Close' }).click({ timeout: 2000 }).catch(() => undefined)

      const tab = page.getByRole('tab', { name: 'Video', exact: true })
      await tab.click()
      await page.getByRole('button', { name: 'Other streams' }).click()
      await page.getByRole('menuitem', { name: /^tpn-test camera/ }).click()
      await expect.poll(() => heard.rtsp, { timeout: 10_000 }).toMatch(/^(OPTIONS|DESCRIBE) rtsp:\/\/[\d.]+:\d+\/main\.264/)
      await expect(page.getByLabel('The stream’s URL')).toHaveValue(/^rtsp:\/\/[\d.]+:\d+\/main\.264$/)
    } finally {
      await new Promise<void>((done) => there.unpublishAll(() => there.destroy(done)))
      craft.close()
      camera.close()
    }
  })
})
