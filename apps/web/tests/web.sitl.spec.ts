/** ArduPilot itself, over a WebSocket: parameters, elevation, and a dataflash log downloaded into the browser. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sitlMissing, startSitl } from '../../../packages/transports/test/sitl.ts'
import { bridge, expect, shot, test } from './app.ts'

test('a copter: its parameters, and a log of it downloaded and opened', async ({ app: { page, errors } }) => {
  const missing = await sitlMissing('copter')
  test.skip(missing !== undefined, missing)
  test.setTimeout(240_000)
  const sitl = await startSitl({ vehicle: 'copter', params: { LOG_DISARMED: 1, LOG_FILE_DSRMROT: 1 } })
  const b = await bridge(sitl)
  // a note of newer firmware may come at any time
  await page.addLocatorHandler(page.getByRole('dialog', { name: /^New Firmware/ }), (d) => d.getByRole('button', { name: 'OK' }).click())
  try {
    await page.locator('.top .chip.conn').click()
    await page.getByLabel('WebSocket address').fill(b.url)
    await page.getByRole('button', { name: 'Connect by WebSocket' }).click()
    await expect(page.locator('.lcard').getByRole('button', { name: 'Disconnect' })).toBeVisible({ timeout: 90_000 })
    await page.getByRole('tab', { name: 'Params' }).click()
    await expect(page.getByText('ACRO_BAL_PITCH')).toBeVisible({ timeout: 60_000 })

    await page.getByRole('button', { name: 'TOOLS' }).click()
    await page.getByRole('button', { name: 'Open: Dataflash Logs' }).click()
    const logs = page.getByRole('dialog', { name: 'Dataflash Logs' })
    await logs.getByRole('button', { name: 'Refresh' }).click()
    await expect(logs.getByRole('checkbox', { name: 'Log 1', exact: true })).toBeVisible({ timeout: 60_000 })
    await logs.getByRole('button', { name: 'Download All' }).click()
    await expect(logs.getByText(/^Downloaded \d+ logs? to /)).toBeVisible({ timeout: 120_000 })
    await shot(page, 'dataflash')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'TOOLS' }).click()
    await page.getByRole('button', { name: 'Open: Log Index' }).click()
    const index = page.getByRole('dialog', { name: 'Log Index' })
    await expect(index.getByText(/\.bin$/).first()).toBeVisible({ timeout: 30_000 })
    await index.getByRole('row').filter({ hasText: '.bin' }).first().getByRole('button', { name: 'View Log' }).click()
    const w = page.getByRole('dialog', { name: 'Log Browse' })
    await expect(w.getByText('ArduCopter V')).toBeVisible({ timeout: 30_000 })
    // byte for byte what is on the vehicle's card
    const got = await page.evaluate(async () => {
      type Folder = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemFileHandle | Folder> }
      const bins: { name: string; data: string }[] = []
      const look = async (f: Folder): Promise<void> => {
        for await (const h of f.values()) {
          if (h.kind === 'directory') await look(h as Folder)
          else if (h.name.endsWith('.bin')) bins.push({ name: h.name, data: [...new Uint8Array(await (await (h as FileSystemFileHandle).getFile()).arrayBuffer())].map((b) => b.toString(16).padStart(2, '0')).join('') })
        }
      }
      await look(await (await navigator.storage.getDirectory()).getDirectoryHandle('TitanPlanner') as Folder)
      return bins
    })
    const card = await readFile(join(sitl.dir, 'logs', '00000001.BIN'))
    const bin = Buffer.from(got[0]!.data, 'hex')
    expect(bin.length).toBeGreaterThan(0)
    expect(bin.equals(card.subarray(0, bin.length))).toBe(true)
    await shot(page, 'browse')
    expect(errors).toEqual([])
  } finally {
    await shot(page, 'sitl-end')
    b.stop()
    await sitl.stop()
  }
})
