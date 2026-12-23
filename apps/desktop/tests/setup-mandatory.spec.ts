import type { Page } from '@playwright/test'
import { expect, resize, shot, test, SMOKE } from './app.ts'

const open = async (page: Page, title: string) => {
  await page.getByRole('navigation', { name: 'Setup pages' }).getByRole('button', { name: title, exact: true }).click()
  const view = page.getByRole('region', { name: title, exact: true })
  await expect(view.getByRole('heading', { level: 2 })).toBeVisible()
  return view
}
const disarm = async (page: Page) => {
  await page.getByRole('button', { name: 'Armed', exact: true }).click()
  const really = page.getByRole('dialog').getByRole('button', { name: /Disarm/ })
  await expect(page.getByRole('button', { name: 'Disarmed', exact: true }).or(really)).toBeVisible()
  if (await really.isVisible()) await really.click()
  await expect(page.getByRole('button', { name: 'Disarmed', exact: true })).toBeVisible()
}
const common = ['Accel Calibration', 'Compass', 'Radio Calibration', 'Motor Setup', 'Servo Output', 'Serial Ports', 'ESC Calibration', 'Battery Monitor', 'Flight Modes', 'FailSafe', 'HW ID', 'ADSB']
/** what asks and changes nothing: each is named, so that a new one has to be put here on purpose */
const reads = new Set(['params.list', 'params.read', 'params.readNames', 'ftp.read', 'compass.state', 'inspector.watch', 'inspector.last', 'host.configure'])
const calls = (page: Page) => page.evaluate(() => (globalThis as unknown as { fakeCalls: string[] }).fakeCalls)

for (const [craft, query, pages] of [['a quad', 'fake=1', ['Frame Type', ...common, 'Initial Tune Params']], ['a plane', 'fake=3', [...common, 'Control Surfaces']]] as const) {
  test.describe(craft, () => {
    test.use({ query })
    test('opening every page writes nothing and sends no command', async ({ started: { page } }) => {
      await page.getByRole('button', { name: 'SETUP', exact: true }).click()
      await page.evaluate(() => void ((globalThis as unknown as { fakeCalls: string[] }).fakeCalls.length = 0))
      for (const title of pages) {
        await open(page, title)
        if (process.env['TPN_SHOTS']) await page.waitForTimeout(400).then(() => shot(page, `${craft}-${title}`))
      }
      // and leaving the last
      await page.getByRole('button', { name: 'FLY', exact: true }).click()
      await page.waitForTimeout(700)
      const made = [...new Set(await calls(page))]
      expect(made.filter((n) => n === 'vehicle.modes' ? false : /^(params\.write|vehicle|motor|outputs|accel|rc|transponder)/.test(n) || (n.startsWith('compass.') && n !== 'compass.state'))).toEqual([])
      expect(made.filter((n) => /^(params|compass|inspector|ftp|host)\./.test(n) && !reads.has(n))).toEqual([])
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })
  })
}

test.describe('what the pages do', () => {
  test.use({ query: 'fake=1' })
  test.beforeEach(async ({ started: { page } }) => {
    await disarm(page)
    await page.getByRole('button', { name: 'SETUP', exact: true }).click()
  })
  test('a motor spins only with the switch on, and Esc stops them', SMOKE, async ({ started: { page } }) => {
    const view = await open(page, 'Motor Setup')
    const spin = view.getByRole('button', { name: 'Spin motor A' })
    await expect(spin).toBeDisabled()
    await expect(view.getByRole('button', { name: 'Spin All' })).toBeDisabled()
    await view.getByRole('switch').click()
    await spin.click()
    await expect(view.getByRole('status')).toContainText('Motor A is spinning: front right')
    await page.keyboard.press('Escape')
    await expect(view.getByRole('status')).toHaveText('Stopped.')
    const made = await calls(page)
    expect([made.filter((n) => n === 'motor.test').length, made.includes('motor.stop')]).toEqual([1, true])
    // left while one spins: it is stopped, and the switch is off on coming back
    await spin.click()
    await open(page, 'HW ID')
    await expect.poll(async () => (await calls(page)).filter((n) => n === 'motor.stop').length).toBe(2)
    await open(page, 'Motor Setup')
    await expect(view.getByRole('switch')).not.toBeChecked()
    await expect(spin).toBeDisabled()
  })
  test('the six positions are taken one after another', async ({ started: { page } }) => {
    const view = await open(page, 'Accel Calibration')
    await view.getByRole('button', { name: 'Calibrate Accel' }).click()
    for (const where of ['level', 'on its left side', 'on its right side', 'nose down', 'nose up', 'on its back']) {
      await expect(view.getByRole('heading', { name: `Place the vehicle ${where}` })).toBeVisible()
      await view.getByRole('button', { name: 'Click when Done' }).click()
    }
    await expect(view.getByText('Calibrated. Restart the flight controller now')).toBeVisible()
  })
  test('a motor is reversed by its tick, and asks for a restart', async ({ started: { page } }) => {
    const view = await open(page, 'Motor Setup'), reverse = view.getByRole('checkbox', { name: 'Reverse motor A' })
    await page.evaluate(() => void ((globalThis as unknown as { fakeCalls: string[] }).fakeCalls.length = 0))
    await expect(reverse).not.toBeChecked()
    await reverse.click()
    await expect(reverse).toBeChecked()
    await expect(view.getByRole('checkbox', { name: 'Reverse motor B' })).not.toBeChecked()
    await expect(view.getByRole('button', { name: 'Reboot' })).toBeVisible()
    await shot(page, 'motor-reversed')
    const made = await calls(page)
    // written, and nothing turned or restarted by it
    expect(made).toContain('params.write')
    expect(made.filter((n) => /^(motor|outputs|vehicle)\./.test(n))).toEqual([])
    await reverse.click()
    await expect(reverse).not.toBeChecked()
  })
  test('a frame writes its class and type, and asks for a restart', SMOKE, async ({ started: { page } }) => {
    const view = await open(page, 'Frame Type')
    await expect(view.getByRole('button', { name: "X, ArduPilot's order" })).toHaveAttribute('aria-pressed', 'true')
    await view.getByRole('button', { name: 'Hexa, 6 motors' }).click()
    await expect(view.getByRole('button', { name: 'Hexa, 6 motors' })).toHaveAttribute('aria-pressed', 'true')
    await expect(view.getByText('keeps to the frame it started with')).toBeVisible()
    await open(page, 'Motor Setup')
    await expect(page.getByRole('table', { name: 'Motors' }).getByRole('row')).toHaveCount(7)
  })
  test('Initial Tune shows the new values first and writes those that are ticked', async ({ started: { page } }) => {
    const view = await open(page, 'Initial Tune Params')
    await view.getByRole('button', { name: 'Calculate' }).click()
    await expect(view.getByRole('row', { name: 'INS_GYRO_FILTER' })).toContainText('46')
    expect((await calls(page)).includes('params.write')).toBe(false)
    await view.getByRole('checkbox', { name: 'Write BATT_LOW_VOLT' }).click()
    await view.getByRole('button', { name: 'Write the ticked ones' }).click()
    await expect(view.getByText(/parameters were written/)).toBeVisible()
    await expect(view.getByRole('row', { name: 'INS_GYRO_FILTER' })).toContainText('The same')
    await expect(view.getByRole('row', { name: 'BATT_LOW_VOLT' })).not.toContainText('The same')
  })
  test('an output is tested and stopped, and Equidistant moves both ends', async ({ started: { page } }) => {
    const view = await open(page, 'Servo Output')
    await view.getByRole('button', { name: 'Test output 5: Sweep' }).click()
    await view.getByRole('button', { name: 'Stop testing output 5' }).click()
    await expect(view.getByRole('button', { name: 'Test output 5: Sweep' })).toBeVisible()
    const trim = view.getByLabel('Trim of output 5', { exact: true })
    await trim.fill('1600')
    await trim.press('Enter')
    await expect(view.getByLabel('Min of output 5')).toHaveValue('1200')
    await expect(view.getByLabel('Max of output 5')).toHaveValue('2000')
  })
  test('the radio calibration is taken step by step, and leaving it writes nothing', SMOKE, async ({ started: { page } }) => {
    const view = await open(page, 'Radio Calibration')
    await view.getByRole('button', { name: 'Calibrate Radio' }).click()
    await expect(view.getByText('Move everything to its limits', { exact: true })).toBeVisible()
    await open(page, 'HW ID')
    await open(page, 'Radio Calibration')
    await expect(view.getByRole('button', { name: 'Calibrate Radio' })).toBeVisible()
    expect((await calls(page)).includes('params.write')).toBe(false)
  })
  test('a port takes another protocol, and a restart is asked for', async ({ started: { page } }) => {
    const view = await open(page, 'Serial Ports')
    await view.getByLabel('Protocol of SERIAL4').click()
    await page.getByRole('option', { name: 'RCIN' }).click()
    await expect(view.getByText('Reboot to use it')).toBeVisible()
    await expect(view.getByLabel('Protocol of SERIAL4')).toContainText('RCIN')
  })
  test('a position of the switch takes a mode and Simple', async ({ started: { page } }) => {
    const view = await open(page, 'Flight Modes')
    await view.getByRole('row', { name: 'Flight Mode 1' }).getByRole('combobox').click()
    await page.getByRole('option', { name: 'Loiter', exact: true }).click()
    const simple = view.getByRole('checkbox', { name: 'Simple Mode 1', exact: true })
    await simple.click()
    await expect(simple).toBeChecked()
  })
  test('a narrow window keeps every page inside it', async ({ started: { page } }) => {
    await resize(page, 1024, 700)
    for (const title of ['Frame Type', ...common, 'Initial Tune Params']) {
      const view = await open(page, title)
      const over = await view.locator('.scroll:visible').first().evaluate((e) => e.scrollWidth - e.clientWidth)
      expect(over, title).toBeLessThanOrEqual(1)
      if (process.env['TPN_SHOTS']) await shot(page, `narrow-${title}`)
    }
    await page.getByRole('button', { name: 'Use the light theme' }).click()
    await open(page, 'FailSafe')
    await shot(page, 'setup-failsafe-narrow-light')
  })
})

test.describe("a plane's motor", () => {
  test.use({ query: 'fake=3' })
  test('is not reversed where its output is not DShot, and says so', async ({ started: { page } }) => {
    await disarm(page)
    await page.getByRole('button', { name: 'SETUP', exact: true }).click()
    const view = await open(page, 'Motor Setup'), reverse = view.getByRole('checkbox', { name: 'Reverse Motor' })
    await page.evaluate(() => void ((globalThis as unknown as { fakeCalls: string[] }).fakeCalls.length = 0))
    await reverse.click()
    await expect(page.getByText(/isn.t set to DShot/)).toBeVisible()
    await expect(reverse).not.toBeChecked()
    expect(await calls(page)).not.toContain('params.write')
  })
  test('spins only with the switch on and after the warning, and is stopped', async ({ started: { page } }) => {
    await disarm(page)
    await page.getByRole('button', { name: 'SETUP', exact: true }).click()
    const view = await open(page, 'Motor Setup'), spin = view.getByRole('button', { name: 'Spin Motor' }), drives = async () => (await calls(page)).filter((n) => n === 'outputs.drive').length
    await expect(spin).toBeDisabled()
    await view.getByRole('switch').click()
    await spin.click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
    expect(await drives()).toBe(0)
    await view.getByLabel('Duration').fill('20')
    await view.getByLabel('Duration').press('Enter')
    await spin.click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'OK' }).click()
    await expect(view.getByRole('status')).toHaveText('Motor is spinning')
    await page.keyboard.press('Escape')
    await expect(view.getByRole('status')).toHaveText('Ready.')
    expect([await drives(), (await calls(page)).includes('outputs.stop')]).toEqual([1, true])
  })
})
