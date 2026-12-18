/** The web server of the real app: its HUD and map as moving JPEGs, and PLAN's View KML. */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { closedPort, expect, shot } from './app.ts'
import { connect, test } from './sitl.ts'

test.setTimeout(240_000)
/** The first pictures of a multipart stream, as a browser takes them apart. */
async function pictures(url: string, count: number, ms = 30_000): Promise<Buffer[]> {
  const stop = AbortSignal.timeout(ms), r = await fetch(url, { signal: stop })
  expect(r.headers.get('content-type')).toMatch(/^multipart\/x-mixed-replace/)
  let held = Buffer.alloc(0)
  const found: Buffer[] = []
  for await (const part of r.body!) {
    held = Buffer.concat([held, part])
    for (;;) {
      const a = held.indexOf(Buffer.from([0xff, 0xd8, 0xff])), b = a < 0 ? -1 : held.indexOf(Buffer.from([0xff, 0xd9, 0x0d, 0x0a]), a)
      if (b < 0) break
      found.push(held.subarray(a, b + 2))
      held = held.subarray(b + 2)
    }
    if (found.length >= count) break
  }
  return found
}
/** In the page: each one's size, and how many colors a grid over it has: a blank one has one. */
const look = (page: Page, jpegs: Buffer[]) => page.evaluate(async (all) => Promise.all(all.map(async (b64) => {
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/jpeg' }))
  const c = new OffscreenCanvas(bitmap.width, bitmap.height), g = c.getContext('2d')!
  g.drawImage(bitmap, 0, 0)
  const d = g.getImageData(0, 0, c.width, c.height).data, colors = new Set<number>()
  for (let i = 0; i < d.length; i += 4 * 997) colors.add((d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!)
  return { width: bitmap.width, height: bitmap.height, colors: colors.size }
})), jpegs.map((j) => j.toString('base64')))

test('the HUD and the map are moving pictures in a browser, and only while somebody looks', async ({ page, sitl }) => {
  await connect(page, sitl)
  const port = await closedPort()
  await page.keyboard.press('ControlOrMeta+f')
  await page.getByRole('dialog', { name: 'Tools' }).getByRole('textbox', { name: 'Search tools' }).fill('Web Server')
  await page.getByRole('button', { name: /: Web Server$/ }).click()
  const w = page.getByRole('dialog', { name: 'Web Server', exact: true })
  await w.getByRole('textbox', { name: 'Port' }).or(w.getByRole('spinbutton', { name: 'Port' })).first().fill(String(port))
  await page.keyboard.press('Tab')
  await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow()
  await w.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(w.getByRole('status')).toContainText(`On port ${port}, for this computer`)
  await shot(page, 'outputs-webserver')

  const hud = await pictures(`http://127.0.0.1:${port}/hud.jpg`, 8)
  expect(hud.length).toBeGreaterThanOrEqual(8)
  // the HUD's clock and horizon move, so they aren't one picture again and again
  expect(new Set(hud.map((j) => j.toString('base64'))).size).toBeGreaterThan(2)
  for (const p of await look(page, hud)) {
    expect([p.width, p.height]).toEqual([640, 360])
    expect(p.colors).toBeGreaterThan(8)
  }
  const map = await pictures(`http://127.0.0.1:${port}/map.jpg`, 3)
  for (const p of await look(page, map)) expect(p.width).toBeGreaterThan(200)
  const both = await pictures(`http://127.0.0.1:${port}/both.jpg`, 3)
  for (const p of await look(page, both)) expect(p.width).toBeGreaterThan(840)
  await writeFile(join(import.meta.dirname, '../test-results/shots/web-both.jpg'), both.at(-1)!)

  await w.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(w.getByRole('status')).toHaveText('Off')
  await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow()
})
