import { networkInterfaces } from 'node:os'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { MulticastBus } from '../../../packages/outputs/src/dronecan.ts'
import { FakeNode } from '../../../packages/core/test/dronecan/fake-node.ts'
import { openSetup, shot } from './app.ts'
import { connect, expect, test } from './sitl.ts'

// SITL's CAN goes out on the adapter of the default route
const adapter = Object.values(networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address
test.use({ vehicle: { vehicle: 'copter', speedup: 1, params: { CAN_P1_DRIVER: 1, CAN_D1_PROTOCOL: 1 } } })
test('works the nodes of the bus of a vehicle: parameters, firmware, files, and one that falls silent', async ({ started: { app, page, userData }, sitl }) => {
  test.skip(!adapter, 'no network adapter')
  const bus = new MulticastBus(1, () => undefined)
  await bus.open(adapter!)
  const gps = new FakeNode(bus, 42), timer = setInterval(() => gps.second(), 1000)
  try {
    await connect(page, sitl)
    await openSetup(page)
    await page.getByRole('button', { name: 'DroneCAN/UAVCAN', exact: true }).click()
    await expect(page.getByText("Press Connect to find the nodes on the autopilot's CAN bus")).toBeVisible()
    await page.getByRole('button', { name: 'Connect', exact: true }).click()
    const row = page.getByRole('row', { name: 'Node 42' })
    await expect(row).toContainText('org.ardupilot.MatekL431-GPS', { timeout: 20_000 })
    await expect(page.getByRole('row', { name: 'Node 10', exact: true })).toContainText(/ardupilot/i)
    await expect(page.getByRole('row', { name: 'Node 127' })).toContainText('This computer')
    await row.getByRole('button').click()

    const pane = page.getByRole('complementary', { name: 'Node 42' })
    await pane.getByRole('button', { name: 'Read Parameters' }).click()
    const value = pane.getByRole('spinbutton', { name: 'GPS_TYPE value' })
    await expect(value).toHaveValue('1')
    // P-FIX-07: what is no number changes nothing
    await value.fill('abc')
    await value.blur()
    await expect(value).toHaveValue('1')
    await expect(pane.getByRole('button', { name: 'Write Parameters' })).toBeDisabled()
    await value.fill('9')
    await value.blur()
    await shot(page, 'dronecan')
    await pane.getByRole('button', { name: 'Write Parameters' }).click()
    expect(gps.params.get('GPS_TYPE')).toBe(1)
    const ask = page.getByRole('alertdialog')
    await expect(ask).toContainText('GPS_TYPE: 1 to 9')
    await ask.getByRole('button', { name: 'Write', exact: true }).click()
    await expect(ask).toContainText('The node has them, and keeps them.')
    expect([gps.params.get('GPS_TYPE'), gps.saved]).toEqual([9, 1])
    await ask.getByRole('button', { name: 'OK' }).click()

    await page.getByRole('button', { name: 'Inspector' }).click()
    const inspector = page.getByRole('dialog', { name: 'DroneCAN Inspector' })
    await inspector.getByRole('row', { name: /42.*NodeStatus/ }).click()
    await inspector.getByRole('button', { name: 'Graph uptime_sec' }).click()
    await expect(inspector.getByText('From node 42')).toBeVisible()
    await page.waitForTimeout(2500)
    await shot(page, 'dronecan-inspector')
    await inspector.getByRole('button', { name: 'Close' }).click()

    const file = join(userData, 'node.bin'), image = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 7) & 255))
    await writeFile(file, image)
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] }) }, file)
    await pane.getByRole('radio', { name: 'Update' }).or(pane.getByRole('tab', { name: 'Update' })).click()
    await pane.getByRole('button', { name: 'Update From a File...' }).click()
    await expect(ask).toContainText('Send node.bin (3 KB) to node 42')
    expect(gps.firmware).toBeUndefined()
    await ask.getByRole('button', { name: 'Update', exact: true }).click()
    await expect(ask).toContainText('The node has read the firmware', { timeout: 20_000 })
    expect(Buffer.from(gps.firmware!).equals(image)).toBe(true)
    await ask.getByRole('button', { name: 'OK' }).click()

    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] }) }, userData)
    await pane.getByRole('radio', { name: 'Files' }).or(pane.getByRole('tab', { name: 'Files' })).click()
    await pane.getByRole('button', { name: 'Show Files' }).click()
    await pane.getByText('log.txt').click()
    await pane.getByRole('button', { name: 'Download' }).click()
    await expect(ask).toContainText('Saved log.txt, 5 bytes.')
    expect(await readFile(join(userData, 'log.txt'), 'utf8')).toBe('hello')
    await ask.getByRole('button', { name: 'OK' }).click()

    gps.silent = true
    await expect(row).toContainText('Silent for', { timeout: 12_000 })
    await page.getByRole('button', { name: 'Install Firmware' }).click()
    await page.getByRole('button', { name: 'DroneCAN/UAVCAN', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled() // leaving it let the bus go
  } finally {
    clearInterval(timer)
    bus.close()
  }
})
