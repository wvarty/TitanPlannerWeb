/** PLAN's survey, generators and autoland, and the stacked orbit, without a vehicle. */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { SURVEY_DEFAULTS } from '../../../packages/core/src/mission/survey-mission.ts'
import { writeSurvey } from '../../../packages/core/src/mission/survey-file.ts'
import { expect, go, resize, shot, test } from './app.ts'

const area = [{ lat: -35.3650, lng: 149.1635 }, { lat: -35.3612, lng: 149.1640 }, { lat: -35.3615, lng: 149.1690 }, { lat: -35.3652, lng: 149.1680 }]
const answerDialogs = (app: ElectronApplication, path: string) => app.evaluate(({ dialog }, file) => {
  dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] })
  dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: file })
}, path)
const rows = (page: Page) => page.locator('.wp-list').evaluate((l) => Number(l.querySelector('.wp-card')?.getAttribute('aria-setsize') ?? 0))
async function insert(page: Page, ...path: string[]) {
  await page.locator('.map canvas').first().click({ button: 'right', position: { x: 300, y: 200 } })
  for (const name of ['Insert', ...path]) await page.getByRole('menuitem', { name, exact: true }).click()
}

test.describe('in PLAN', () => {
  test.beforeEach(async ({ started: { page } }) => {
    await go(page, 'PLAN')
    await expect(page.locator('.wp-list')).toBeVisible()
  })
  test('a survey is opened from a file, changed, added to the mission, and remembered', async ({ started: { app, page, userData } }) => {
    const file = join(userData, 'field.grid')
    await writeFile(file, writeSurvey(area, { ...SURVEY_DEFAULTS, camera: 'Canon S100', altitude: 80 }))
    await answerDialogs(app, file)
    await insert(page, 'Advanced', 'Survey (Grid)')
    await page.getByRole('button', { name: 'Load a File' }).click()
    const window = page.getByRole('dialog', { name: 'Survey (Grid)' })
    await expect(window.getByRole('spinbutton', { name: 'Altitude' })).toHaveValue('80')
    const stats = window.getByLabel('What it comes to')
    await expect(stats).toContainText('18.15 ha')
    const photos = async () => Number((await stats.locator('.stat', { hasText: /^\d+Photos$/ }).locator('b').textContent())!)
    const before = await photos()
    expect(before).toBeGreaterThan(50)
    // lower, so more photos
    await window.getByRole('spinbutton', { name: 'Altitude' }).fill('50')
    await page.keyboard.press('Enter')
    await expect.poll(photos).toBeGreaterThan(before * 1.5)
    await window.getByText('Footprints', { exact: true }).click()
    await window.getByRole('radio', { name: 'Lines' }).click()
    await expect(window.getByRole('spinbutton', { name: 'Distance between lines' })).toBeDisabled()
    await shot(page, 'survey')
    // kept in a file
    await page.keyboard.press('Control+s')
    await expect.poll(() => readFile(file, 'utf8').then((t) => /<alt>50<\/alt>/.test(t))).toBe(true)
    await window.getByRole('button', { name: 'Add to Mission' }).click()
    await expect(window).toHaveCount(0)
    const added = await rows(page)
    expect(added).toBeGreaterThan(20)
    await expect.poll(() => readFile(join(userData, 'settings.json'), 'utf8').then((t) => (JSON.parse(t) as Record<string, string>)['grid_alt'])).toBe('50')
    // all of it is one step back
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => rows(page)).toBe(0)
  })
  test('a split survey without a landing is refused in words, and a face map is made from a file’s line', async ({ started: { app, page, userData } }) => {
    const file = join(userData, 'field.grid')
    await writeFile(file, writeSurvey(area, { ...SURVEY_DEFAULTS, flights: 2, takeoffAndLand: false }))
    await answerDialogs(app, file)
    await insert(page, 'Advanced', 'Survey (Grid)')
    await page.getByRole('button', { name: 'Load a File' }).click()
    await page.getByRole('button', { name: 'Add to Mission' }).click()
    await expect(page.getByText('Each flight of a split survey needs a takeoff and landing')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByRole('radio', { name: 'Face Map' }).click()
    await expect(page.getByRole('img', { name: /^The face from the side/ })).toBeVisible()
    await page.getByRole('spinbutton', { name: 'Benches' }).fill('3')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('img', { name: /3 benches/ })).toBeVisible()
    await shot(page, 'facemap')
    await page.getByRole('button', { name: 'Add to Mission' }).click()
    await expect.poll(() => rows(page)).toBeGreaterThan(10)
  })
  test('a circle of waypoints and some text', async ({ started: { page } }) => {
    await insert(page, 'Advanced', 'Create Wp Circle')
    await page.getByRole('spinbutton', { name: 'Points' }).fill('12')
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Add to Mission' }).click()
    await expect.poll(() => rows(page)).toBe(13)
    await insert(page, 'Advanced', 'Text')
    await page.keyboard.type('HI')
    await page.getByRole('button', { name: 'Add to Mission' }).click()
    await expect.poll(() => rows(page)).toBe(25)
  })
  test('an autoland is added, changed as one, and taken out', async ({ started: { page } }) => {
    await insert(page, 'Fixed Wing Autoland')
    const panel = page.getByRole('complementary', { name: 'Fixed Wing Autoland' })
    await expect(panel).toBeVisible()
    await expect.poll(() => rows(page)).toBe(8)
    const heading = panel.getByRole('spinbutton', { name: 'Landing heading' })
    await heading.fill('254')
    await page.keyboard.press('Enter')
    await expect(heading).toHaveValue('254')
    await expect.poll(() => rows(page)).toBe(8)
    // the landing is dragged; its heading stays
    const box = (await page.locator('.autoland-h.move').boundingBox())!
    await page.mouse.move(box.x + 11, box.y + 11)
    await page.mouse.down()
    await page.mouse.move(box.x + 80, box.y + 30, { steps: 5 })
    await page.mouse.up()
    await expect(heading).toHaveValue('254')
    const after = (await page.locator('.autoland-h.move').boundingBox())!
    expect(after.x - box.x).toBeGreaterThan(50)
    await shot(page, 'autoland')
    await panel.getByRole('button', { name: 'Remove sequence' }).click()
    await expect(panel).toHaveCount(0)
    await expect.poll(() => rows(page)).toBe(0)
  })
})

test.describe('over FLY', () => {
  test.use({ query: 'fake=3' })
  test('a stacked orbit asks first, and sends to one plane after the other', async ({ started: { page } }) => {
    await page.locator('.map canvas').first().click({ button: 'right', position: { x: 300, y: 200 } })
    // in Misc, while several vehicles are connected
    await page.getByRole('menuitem', { name: 'Misc', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Stacked orbit here' }).click()
    const window = page.getByRole('dialog', { name: 'Stacked Orbit' })
    await expect(window.getByText(/^Center: -?\d+\.\d{6}, /)).toBeVisible()
    await expect(window.getByText('Tick the aircraft to stack.')).toBeVisible()
    await expect(window.getByRole('button', { name: 'Send Stacked Orbit' })).toBeDisabled()
    const planes = window.getByRole('checkbox').and(page.locator(':enabled'))
    const n = await planes.count()
    expect(n).toBeGreaterThan(0)
    for (let i = 0; i < n; i++) await planes.nth(i).check({ force: true })
    await expect(window.getByText(new RegExp(`^${n} aircraft, `))).toBeVisible()
    await shot(page, 'stacked-orbit')
    await window.getByRole('button', { name: 'Send Stacked Orbit' }).click()
    const question = page.getByRole('alertdialog', { name: 'Stacked Orbit' })
    await expect(question).toContainText(`Send ${n} aircraft to orbit`)
    await question.getByRole('button', { name: `Send ${n} Aircraft` }).click()
    await expect(window.getByText('Accepted')).toHaveCount(n, { timeout: 15_000 })
    await resize(page, 900, 700)
    await shot(page, 'stacked-orbit-narrow')
  })
})
