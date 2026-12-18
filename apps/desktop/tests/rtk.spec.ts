/** RTK/GPS Inject from its page, with an NTRIP service made up here. The receivers: packages/outputs/test/rtk.test.ts. */
import { readFile } from 'node:fs/promises'
import { createServer, type Socket } from 'node:net'
import { join } from 'node:path'
import { Msm7, rtcm1005 } from '../../../packages/core/test/rtcm/frames.ts'
import { expect, openSetup, shot, test } from './app.ts'

test.use({ query: '' })
test('connects to an NTRIP service, shows what comes in, and saves the base', async ({ started: { page, userData } }) => {
  const sockets: Socket[] = []
  const server = createServer((s) => {
    sockets.push(s)
    s.on('error', () => undefined)
    s.once('data', () => {
      s.write('ICY 200 OK\r\n')
      const t = setInterval(() => { for (const b of [rtcm1005, Msm7(1077, 1, [[3, 45], [17, 38], [22, 51]]), Msm7(1087, 1, [[4, 30], [9, 42]])]) s.write(b) }, 300)
      s.on('close', () => clearInterval(t))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  try {
    await openSetup(page)
    await page.getByRole('button', { name: 'RTK/GPS Inject', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeDisabled()
    await page.getByRole('combobox', { name: 'Source' }).click()
    await page.getByRole('option', { name: 'NTRIP service' }).click()
    await page.getByRole('textbox', { name: 'Address' }).fill(`http://me:pw@127.0.0.1:${(server.address() as { port: number }).port}/M`)
    await page.getByRole('button', { name: 'Connect', exact: true }).click()
    await expect(page.getByText(/^Connected, \d+ B\/s$/)).toBeVisible()
    const heard = page.getByRole('group', { name: 'Heard from the base' })
    await expect(heard.getByText('Receiving')).toHaveCount(3)
    await expect(page.getByLabel('Messages')).toContainText(/RTCM 1005 \(\d+\), RTCM 1077 \(\d+\), RTCM 1087/)
    await shot(page, 'rtk')
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect(page.getByText('Not connected').last()).toBeVisible()

    // a receiver of one's own has saved positions
    await page.getByRole('combobox', { name: 'Source' }).click()
    await page.getByRole('option', { name: 'TCP, from another computer' }).click()
    await page.getByRole('button', { name: 'Save Position' }).click()
    const name = page.getByRole('textbox', { name: 'Enter a name for this position' })
    await name.fill('Home field')
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Home field. Only right with the antenna where it was.')).toBeVisible()
    await expect.poll(() => readFile(join(userData, 'TitanPlanner', 'baseposlist.xml'), 'utf8').catch(() => '')).toContain('<Tag>Home field</Tag>')
    await shot(page, 'rtk-saved')
    // at another place the saved position is forgotten, and stays in the list
    await page.getByRole('button', { name: 'Survey Again' }).click()
    await expect(page.getByText('Home field. Only right with the antenna where it was.')).toBeHidden()
    expect(await readFile(join(userData, 'TitanPlanner', 'baseposlist.xml'), 'utf8')).toContain('<Tag>Home field</Tag>')
  } finally {
    sockets.forEach((s) => s.destroy())
    server.close()
  }
})
