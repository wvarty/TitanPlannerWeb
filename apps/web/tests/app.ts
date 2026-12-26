/** The built app in Chrome, hidden, with a profile of its own for each test; its server on a port of its own. */
import type { AddressInfo } from 'node:net'
import { connect } from 'node:net'
import { test as base, type Page } from '@playwright/test'
import { WebSocketServer } from 'ws'
import { serve } from '../scripts/serve.ts'
import { dist } from '../scripts/vite.ts'

export { expect } from '@playwright/test'
export interface App { url: string; page: Page; /** what the page and its workers wrote that is an error */ errors: string[] }
export const test = base.extend<{ app: App }>({
  app: async ({ page }, use) => {
    const server = serve(dist)
    await new Promise<void>((done) => server.listen(0, 'localhost', done))
    const url = `http://localhost:${(server.address() as AddressInfo).port}/`
    const errors: string[] = []
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('pageerror', (e) => errors.push(e.stack ?? e.message))
    // nothing of this computer's is opened by itself
    await page.goto(`${url}?quiet=1`)
    await page.getByRole('navigation', { name: 'Screens' }).waitFor()
    await use({ url, page, errors })
    server.closeAllConnections()
    server.close()
  },
})
/** In the open Connection panel. */
export async function addWebSocket(page: Page, url: string): Promise<void> {
  await page.getByRole('button', { name: 'Add link' }).click()
  await page.getByRole('menuitem', { name: 'WebSocket' }).click()
  await page.getByLabel('WebSocket address').fill(url)
}
/** The Tools window: the screens' menu, with its button, hides itself while a vehicle is connected. */
export async function tools(page: Page): Promise<void> {
  const show = page.getByRole('button', { name: 'Show the screens' })
  if (await show.isVisible()) await show.click()
  await page.getByRole('button', { name: 'TOOLS' }).click()
}
export const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${name}.png` })

/** A vehicle that is heard by TCP, for a browser: each message of a WebSocket is what came. */
export async function bridge(to: { host: string; port: number }): Promise<{ url: string; stop(): void }> {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  await new Promise((done) => server.once('listening', done))
  server.on('connection', (ws) => {
    const s = connect(to.port, to.host)
    s.on('data', (d) => ws.send(d)).on('close', () => ws.close()).on('error', () => ws.close())
    ws.on('message', (d: Buffer) => s.write(d)).on('close', () => s.destroy())
  })
  return { url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`, stop: () => {
    for (const c of server.clients) c.terminate()
    server.close()
  } }
}
