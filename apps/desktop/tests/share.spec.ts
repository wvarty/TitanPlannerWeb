/** A phone joins the app by the code on its screen, is given control, and gives it back. */
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { encodeV2 } from '@tgcs/core/mavlink/frame.ts'
import { readJoinLink, type Role } from '@tgcs/core/share/session.ts'
import decodeQR from 'qr/decode.js'
import { dial, type Session } from '../../../packages/ui/src/connection/laptop-link.ts'
import { addLink, expect, shot, test } from './app.ts'

test.use({ query: '' })
test.setTimeout(60_000)
const heartbeat = () => Buffer.from(encodeV2('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, { sysid: 1, compid: 1 }))
let craft: Server, timer: NodeJS.Timeout, session: Session | undefined
const sockets = new Set<Socket>()
test.beforeAll(async () => {
  craft = createServer((s) => { sockets.add(s); s.on('error', () => {}).on('data', () => {}).on('close', () => sockets.delete(s)); s.write(heartbeat()) })
  await new Promise<void>((r) => craft.listen(0, '127.0.0.1', r))
  timer = setInterval(() => { for (const s of sockets) s.write(heartbeat()) }, 500)
})
test.afterAll(() => {
  clearInterval(timer)
  session?.close()
  for (const s of sockets) s.destroy()
  craft.close()
})

test('a phone joins by the code on the screen, and has control while the laptop lets it', async ({ started: { page } }) => {
  await page.getByRole('button', { name: 'Connection', exact: true }).click()
  await page.getByRole('button', { name: 'Connection Options…' }).click()
  await page.getByText('Get the parameters when connecting').click()
  await page.getByRole('button', { name: 'OK', exact: true }).click()
  await addLink(page, 'TCP', `127.0.0.1:${(craft.address() as AddressInfo).port}`)
  const panel = page.locator('[data-part="connection"]')
  const add = panel.getByRole('button', { name: 'Connect a phone or tablet' })
  // a new vehicle puts the panel away
  await page.getByRole('button', { name: /^Connection: / }).waitFor()
  if (!(await add.isVisible())) await page.getByRole('button', { name: /^Connection: / }).click()
  await add.click()
  const picture = panel.getByRole('img', { name: 'Code to scan' })
  await picture.scrollIntoViewIfNeeded()
  await shot(page, 'share-code')
  // as a camera sees it
  const png = (await picture.screenshot()).toString('base64')
  const seen = await page.evaluate(async (b) => {
    const image = new Image()
    image.src = `data:image/png;base64,${b}`
    await image.decode()
    const c = document.createElement('canvas')
    c.width = image.width
    c.height = image.height
    const g = c.getContext('2d')!
    g.drawImage(image, 0, 0)
    return { width: c.width, height: c.height, data: [...g.getImageData(0, 0, c.width, c.height).data] }
  }, png)
  const code = readJoinLink(decodeQR({ ...seen, data: Uint8Array.from(seen.data) }))!
  let role: Role = 'view'
  session = await dial({ ...code, hosts: ['127.0.0.1'] }, { id: 'phone-of-the-test', name: 'Pixel' }, 'control', { note: (n) => { if ('role' in n) role = n.role }, gone: () => {} })
  const card = panel.locator('[aria-label="Pixel"]')
  await expect(card).toContainText('Wants control')
  await shot(page, 'share-asks')
  await card.getByRole('button', { name: 'Hand Over' }).click()
  await expect(card).toContainText('Has control')
  expect(role).toBe('control')
  await shot(page, 'share-control')
  await card.getByRole('button', { name: 'Take Back Control' }).click()
  await expect(card).toContainText('View only')
  await expect.poll(() => role).toBe('view')
  await card.getByRole('button', { name: 'Remove Pixel' }).click()
  await expect(card).toHaveCount(0)
})
