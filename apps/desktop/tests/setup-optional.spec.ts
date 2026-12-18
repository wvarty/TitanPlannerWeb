import type { Page } from '@playwright/test'
import { expect, resize, shot, test } from './app.ts'

const open = async (page: Page, title: string) => {
  await page.getByRole('navigation', { name: 'Setup pages' }).getByRole('button', { name: title, exact: true }).click()
  const view = page.getByRole('region', { name: title, exact: true })
  await expect(view.getByRole('heading', { level: 2 }).first()).toBeVisible()
  return view
}
const setup = async (page: Page) => {
  await page.getByRole('button', { name: 'SETUP', exact: true }).click()
  const section = page.getByRole('navigation', { name: 'Setup pages' }).getByRole('button', { name: 'Optional Hardware' })
  if ((await section.getAttribute('aria-expanded')) !== 'true') await section.click()
}
const PAGES = ['CAN GPS Order', 'Joystick', 'Compass/Motor Calib', 'Range Finder', 'Airspeed', 'PX4Flow', 'Optical Flow', 'OSD', 'Camera Gimbal', 'Parachute', 'FFT Setup']
const reads = new Set(['params.list', 'params.read', 'params.readNames', 'inspector.watch', 'inspector.last', 'host.configure', 'vehicle.modes', 'vehicle.messages', 'vehicle.state', 'vehicle.list'])
const calls = (page: Page) => page.evaluate(() => (globalThis as unknown as { fakeCalls: string[] }).fakeCalls)
const clear = (page: Page) => page.evaluate(() => void ((globalThis as unknown as { fakeCalls: string[] }).fakeCalls.length = 0))

const disarm = async (page: Page) => {
  await page.getByRole('button', { name: 'Armed', exact: true }).click()
  const really = page.locator('dialog[open]').getByRole('button', { name: /Disarm/ }), off = page.getByRole('button', { name: 'Disarmed', exact: true })
  await expect(off.or(really)).toBeVisible()
  if (await really.isVisible()) await really.click()
  await expect(off).toBeVisible()
}
/** A gamepad the browser doesn't have: what it reads is set from here. */
const pad = (page: Page, change: { axes?: Record<number, number>; button?: number; down?: boolean; gone?: boolean } = {}) => page.evaluate((c) => {
  const g = globalThis as unknown as { pad?: { id: string; index: number; connected: boolean; mapping: string; axes: number[]; buttons: { pressed: boolean; value: number }[] } | null }
  if (c.gone) g.pad = null
  else g.pad ??= { id: 'Test Stick (Vendor: 1234 Product: 5678)', index: 0, connected: true, mapping: '', axes: [0, 0, 0, 0], buttons: Array.from({ length: 12 }, () => ({ pressed: false, value: 0 })) }
  for (const [i, v] of Object.entries(c.axes ?? {})) g.pad!.axes[Number(i)] = v
  if (c.button !== undefined) g.pad!.buttons[c.button] = { pressed: c.down ?? true, value: c.down === false ? 0 : 1 }
  navigator.getGamepads = () => [g.pad as unknown as Gamepad]
}, change)

for (const [craft, query] of [['a quad', 'fake=1'], ['a plane', 'fake=3']] as const) {
  test.describe(craft, () => {
    test.use({ query })
    test('opening every page writes nothing and sends no command', async ({ started: { page } }) => {
      await setup(page)
      await clear(page)
      for (const title of PAGES) {
        await open(page, title)
        if (process.env['TPN_SHOTS']) await page.waitForTimeout(400).then(() => shot(page, `optional-${craft}-${title.replace('/', '-')}`))
      }
      await page.getByRole('button', { name: 'FLY', exact: true }).click()
      await page.waitForTimeout(700)
      const made = [...new Set(await calls(page))].filter((n) => /^(params|vehicle|motor|outputs|compassmot|px4flow|joystick|inspector|host)\./.test(n))
      expect(made.filter((n) => !reads.has(n))).toEqual([])
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })
  })
}

test.describe('the joystick', () => {
  test.use({ query: 'fake=1' })
  test('an open list keeps its order when a joystick is found', async ({ started: { page } }) => {
    await setup(page)
    const view = await open(page, 'Joystick')
    const axis = view.getByRole('combobox', { name: 'Channel 2 axis', exact: true })
    await axis.click()
    const options = page.getByRole('option'), before = await options.allTextContents(), y = page.getByRole('option', { name: 'Y', exact: true })
    const at = await y.boundingBox()
    await pad(page)
    await expect(view.getByRole('combobox', { name: 'Joystick', exact: true })).toContainText('Test Stick')
    expect(await options.allTextContents()).toEqual(before)
    await page.mouse.click(at!.x + at!.width / 2, at!.y + at!.height / 2)
    await expect(axis).toContainText('Y')
    // the next time it opens, this joystick's come first
    await axis.click()
    await expect(options.nth(2)).toContainText('Y')
    await page.keyboard.press('Escape')
  })
  test('is found, set up, saved, enabled, and lost', async ({ started: { page } }) => {
    await setup(page)
    const view = await open(page, 'Joystick')
    await expect(view.getByRole('status')).toContainText('None found')
    await expect(view.getByRole('button', { name: 'Enable', exact: true })).toBeDisabled()
    await pad(page)
    await expect(view.getByRole('combobox', { name: 'Joystick', exact: true })).toContainText('Test Stick')
    await expect(page.getByRole('button', { name: 'Joystick, disabled' })).toBeVisible()

    // an axis by moving it
    await view.getByRole('button', { name: 'Detect the axis of channel 1', exact: true }).click()
    for (const v of [0.4, 0.9, -0.9]) await pad(page, { axes: { 0: v } }).then(() => page.waitForTimeout(80))
    await expect(view.getByRole('combobox', { name: 'Channel 1 axis', exact: true })).toContainText('X', { timeout: 5000 })
    await pad(page, { axes: { 0: 1 } })
    await expect(view.getByRole('row', { name: 'Channel 1', exact: true })).toContainText('1900')
    await view.getByRole('checkbox', { name: 'Channel 1 reverse', exact: true }).click()
    await expect(view.getByRole('row', { name: 'Channel 1', exact: true })).toContainText('1100')

    // a button by pressing it, and its settings
    await view.getByRole('button', { name: 'Detect the button of row 1', exact: true }).click()
    await pad(page, { button: 2 })
    await expect(view.getByRole('combobox', { name: 'Row 1 button', exact: true })).toContainText('3')
    await pad(page, { button: 2, down: false })
    await view.getByRole('combobox', { name: 'Row 1 function', exact: true }).click()
    await page.getByRole('option', { name: 'Move a servo', exact: true }).click()
    await view.getByRole('button', { name: 'Row 1 settings', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Move a servo' })
    await dialog.getByLabel('Servo', { exact: true }).fill('9')
    await dialog.getByRole('button', { name: 'OK' }).click()
    await expect(view.getByRole('row', { name: 'Button row 1', exact: true })).toContainText('Servo 9 to 1500')

    await expect(view).toContainText('Changed, and not saved yet')
    await view.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(view).not.toContainText('Changed, and not saved yet')
    if (process.env['TPN_SHOTS']) {
      await shot(page, 'optional-joystick')
      await resize(page, 1000, 760)
      await shot(page, 'optional-joystick-narrow')
      await page.getByRole('button', { name: 'Use the light theme' }).click()
      await shot(page, 'optional-joystick-light')
      await page.getByRole('button', { name: 'Use the dark theme' }).click()
    }

    expect((await calls(page)).filter((n) => n.startsWith('joystick.'))).toEqual([])
    await view.getByRole('button', { name: 'Enable', exact: true }).click()
    await expect(view.getByRole('status')).toContainText('it flies the vehicle, 50 times a second')
    await expect(page.getByRole('button', { name: 'Joystick, enabled' })).toBeVisible()
    await expect(view.getByRole('row', { name: 'Channel 1', exact: true })).toContainText('1000')
    await pad(page, { button: 2 })
    await expect(page.getByText('Move a servo', { exact: true }).last()).toBeVisible()
    // it goes on flying on another screen
    await page.getByRole('button', { name: 'FLY', exact: true }).click()
    await clear(page)
    await expect.poll(async () => (await calls(page)).filter((n) => n === 'joystick.reading').length).toBeGreaterThan(5)
    await pad(page, { gone: true })
    await expect(page.locator('dialog[open]')).toContainText('Test Stick disconnected. RC override released')
    await page.locator('dialog[open]').getByRole('button').first().click()
    await clear(page)
    await page.waitForTimeout(300)
    expect((await calls(page)).filter((n) => n === 'joystick.reading')).toEqual([])
  })
  test('the chip and Ctrl+J', async ({ started: { page } }) => {
    await pad(page)
    await page.getByRole('button', { name: 'Joystick, disabled' }).click({ timeout: 5000 })
    await page.getByRole('menuitem', { name: 'Enable' }).click()
    await page.getByRole('button', { name: 'Joystick, enabled' }).click()
    await page.getByRole('menuitem', { name: 'Disable' }).click()
    await expect(page.getByRole('button', { name: 'Joystick, disabled' })).toBeVisible()
    await page.keyboard.press('ControlOrMeta+j')
    await expect(page.getByRole('dialog', { name: 'Joystick' })).toContainText('What it reads')
    if (process.env['TPN_SHOTS']) await shot(page, 'optional-joystick-window')
  })
  test('Raw Sensors', async ({ started: { page } }) => {
    await clear(page)
    await page.getByRole('button', { name: 'TOOLS', exact: true }).click()
    await page.getByRole('button', { name: /Raw Sensors/ }).first().click()
    const view = page.getByRole('dialog', { name: 'Raw Sensors' })
    await expect(view.getByRole('checkbox', { name: 'Gyro Z' })).toBeChecked()
    await page.waitForTimeout(800)
    if (process.env['TPN_SHOTS']) await shot(page, 'optional-rawsensors')
    await view.getByText('Radio', { exact: true }).click()
    await expect(view).toContainText('Servo/Motor OUT')
    expect((await calls(page)).filter((n) => /^(params\.write|vehicle\.(command|arm|setMode))/.test(n))).toEqual([])
  })
})

test.describe('what the pages do', () => {
  test.use({ query: 'fake=1' })
  test('only the settings of the chosen type show, and another use of an output is asked about', async ({ started: { page } }) => {
    await setup(page)
    let view = await open(page, 'Range Finder')
    await expect(view.getByText('Address', { exact: true })).toBeVisible()
    await expect(view.getByText('Pin', { exact: true })).toHaveCount(0)
    await view.getByRole('combobox', { name: /^Type/ }).click()
    await page.getByRole('option', { name: /^Analog/ }).click()
    await expect(view.getByText('Pin', { exact: true })).toBeVisible()
    await expect(view.getByText('Address', { exact: true })).toHaveCount(0)
    await expect(view.getByRole('button', { name: 'Reboot' })).toBeVisible()

    view = await open(page, 'Parachute')
    await clear(page)
    await view.getByRole('combobox', { name: 'Servo output' }).click()
    await page.getByRole('option', { name: /^Output 1\b/ }).first().click()
    await expect(page.locator('dialog[open]')).toContainText('Use it for the parachute instead?')
    await page.locator('dialog[open]').getByRole('button', { name: 'Cancel' }).click()
    expect((await calls(page)).filter((n) => n === 'params.write')).toEqual([])
    await view.getByRole('combobox', { name: 'Servo output' }).click()
    await page.getByRole('option', { name: 'Output 9', exact: true }).click()
    await expect(view.getByRole('combobox', { name: 'Servo output' })).toContainText('Output 9')
    expect((await calls(page)).filter((n) => n === 'params.write')).toHaveLength(1)
  })
  test('compass/motor calibration, a gimbal\'s output, the OSD\'s rates', async ({ started: { page } }) => {
    await setup(page)
    let view = await open(page, 'Compass/Motor Calib')
    await expect(view.getByRole('button', { name: 'Start' })).toBeDisabled() // armed
    await disarm(page)
    await view.getByRole('button', { name: 'Start' }).click()
    await expect(view.getByRole('status')).toContainText('raise the throttle')
    await expect(view.getByRole('group', { name: 'Throttle', exact: true })).toContainText('70.0')
    await expect(view.getByRole('button', { name: 'Finish' })).toBeEnabled()
    await view.getByRole('button', { name: 'Finish' }).click()
    await expect(view.getByRole('status')).toHaveText('Calibration successful')
    await view.getByRole('button', { name: 'Start' }).click()
    await view.getByRole('button', { name: 'Cancel' }).click()
    await expect(view.getByRole('status')).toHaveText('Canceled')

    view = await open(page, 'Camera Gimbal')
    await view.getByRole('combobox', { name: 'Looks down and up: servo output' }).click()
    await page.getByRole('option', { name: 'Output 9', exact: true }).click()
    await expect(view.getByLabel('Down to (SERVO9_MIN)')).toHaveValue('1100')
    await expect(view.getByLabel('Down to (MNT1_PITCH_MIN)')).toHaveValue('-90')

    view = await open(page, 'OSD')
    await expect(view).toContainText('3 of its streams are slower than an OSD needs')
    await view.getByRole('button', { name: 'Enable Telemetry' }).click()
    await expect(view.getByRole('status')).toHaveText('Set on one port.')
    await expect(view.getByText('Fast enough for an OSD')).toHaveCount(2)
  })
  test('changes to a joystick are asked about on leaving its page', async ({ started: { page } }) => {
    await pad(page)
    await setup(page)
    const view = await open(page, 'Joystick')
    const expo = view.getByLabel('Channel 2 expo')
    const axis = view.getByRole('combobox', { name: 'Channel 2 axis', exact: true })
    await axis.click()
    await page.getByRole('option', { name: 'Y', exact: true }).click()
    await expo.fill('30')
    await expo.press('Enter')
    await page.getByRole('button', { name: 'FLY', exact: true }).click()
    await expect(page.locator('dialog[open]')).toContainText('Save the changes to the Copter settings of Test Stick?')
    await page.locator('dialog[open]').getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('button', { name: 'SETUP', exact: true }).click()
    await expect(axis).toContainText('Y')
    await expect(expo).toHaveValue('30')
  })
})
