/** SETUP's pages on the vehicles they are for, and the LRH Dashboard in flight. A second ground station on the vehicle reads what they wrote. */
import { createSocket } from 'node:dgram'
import type { Locator, Page } from '@playwright/test'
import { MAV_CMD } from '../../../packages/core/src/mavlink/generated/enums.ts'
import { MSG_ID } from '../../../packages/core/src/mavlink/index.ts'
import { Bench, sleep } from '../test/bench.ts'
import { connect, expect, test } from './sitl.ts'

const setup = (page: Page) => page.getByRole('button', { name: 'SETUP', exact: true }).click()
async function open(page: Page, title: string): Promise<Locator> {
  const list = page.getByRole('navigation', { name: 'Setup pages' }), group = list.getByRole('button', { name: 'Optional Hardware' })
  const entry = list.getByRole('button', { name: title, exact: true })
  if (!(await entry.isVisible())) await group.click()
  await entry.click()
  const view = page.getByRole('region', { name: title, exact: true })
  await expect(view.getByRole('heading', { level: 2 })).toBeVisible()
  return view
}
async function pick(page: Page, box: Locator, option: string | RegExp) {
  await box.click()
  await page.getByRole('option', { name: option, ...(typeof option === 'string' && { exact: true }) }).first().click()
}
/** A list by its option, or while the descriptions of this version aren't downloaded, a number. */
async function choose(page: Page, view: Locator, label: RegExp, option: string | RegExp, value: number) {
  const box = view.getByLabel(label).filter({ visible: true }).first()
  if ((await box.getAttribute('role')) === 'combobox') await pick(page, box, option)
  else await fill(box, String(value))
}
async function fill(box: Locator, value: string) {
  await box.fill(value)
  await box.press('Enter')
}
/** The vehicle has these then, which it is asked for itself. */
const has = async (b: Bench, values: Record<string, number>) => {
  for (const [name, value] of Object.entries(values)) await expect.poll(() => b.read(name), { message: name, timeout: 10_000 }).toBeCloseTo(value, 3)
}
/** A transmitter: SITL's receiver is UDP port 5501 and up, sixteen pulses a packet, 50 times a second. */
function transmitter(tcp: number) {
  const socket = createSocket('udp4'), channels = new Array<number>(16).fill(1500)
  const timer = setInterval(() => {
    const b = Buffer.alloc(32)
    channels.forEach((v, i) => b.writeUInt16LE(v, i * 2))
    socket.send(b, 5501 + tcp - 5760, '127.0.0.1')
  }, 20)
  return { channels, stop: () => { clearInterval(timer); socket.close() } }
}
const ROLL = 0, PITCH = 1, THROTTLE = 2, YAW = 3

test.describe('a plane', () => {
  test.use({ vehicle: { vehicle: 'plane', speedup: 3, params: { MNT1_TYPE: 1, SIM_ADSB_COUNT: 4, SERIAL5_PROTOCOL: 35, INS_LOG_BAT_MASK: 0 }, args: ['--serial5=sim:adsb'] } })
  test('its radio, surfaces, OSD, gimbal, FFT and ADSB pages, and the LRH Dashboard as it flies', async ({ page, sitl }) => {
    test.setTimeout(400_000)
    const b = new Bench(), radio = transmitter(sitl.port), ch = radio.channels
    try {
      ch[THROTTLE] = 1100
      await connect(page, sitl)
      await b.connect(sitl.port + 3) // the simulated aircraft take the second
      await setup(page)

      let view = await open(page, 'Radio Calibration')
      await view.getByRole('button', { name: 'Calibrate Radio' }).click()
      await sleep(600) // two presses at once count as one
      for (const at of [1100, 1900]) {
        for (let i = 0; i < 8; i++) ch[i] = at
        await expect(view.getByRole('row', { name: 'Channel 8' })).toContainText(String(at))
        await sleep(400)
      }
      await expect(view.getByText(/^Not at both ends yet: (?!.*Roll)/)).toBeVisible()
      for (let i = 0; i < 8; i++) ch[i] = i === THROTTLE ? 1100 : 1510
      await view.getByRole('button', { name: 'Done' }).click()
      await expect(view.getByText('The sticks are at rest.')).toBeVisible()
      await sleep(600)
      await view.getByRole('button', { name: 'Save' }).click()
      await expect(view.getByText(/^8 channels calibrated/)).toBeVisible({ timeout: 20_000 })
      await has(b, { RC1_MIN: 1100, RC1_TRIM: 1510, RC1_MAX: 1900, RC3_MIN: 1100, RC3_TRIM: 1100, RC3_MAX: 1900, RC8_MIN: 1100, RC8_MAX: 1900 })

      await b.client.call('vehicle.setMode', { vehicle: b.key, mode: 'Manual' })
      const out = (n: number) => Number(b.state[`ch${n}out`])
      const servos = async (f: Record<number, number>) => {
        await b.write(Object.entries(f).map(([n, value]) => ({ name: `SERVO${n}_FUNCTION`, value })))
        await b.write(Object.keys(f).flatMap((n) => [{ name: `SERVO${n}_REVERSED`, value: 0 }]))
      }
      // SERVOn_FUNCTION: 4 aileron, 19 elevator, 21 rudder, 77 and 78 elevons, 79 and 80 V-tail
      const center = () => { ch[ROLL] = ch[PITCH] = ch[YAW] = 1510 }
      const outs = () => [1, 2, 4].map(out)
      view = await open(page, 'Control Surfaces')
      const question = view.getByLabel('Question')
      // and how many surfaces each stick and tilt asks about
      for (const [name, f, counts] of [['aileron', { 1: 4, 2: 19, 4: 21 }, [2, 1, 1, 2, 1]], ['elevon', { 1: 77, 2: 78, 4: 21 }, [2, 2, 1, 2, 2]], ['V-tail', { 1: 4, 2: 79, 4: 80 }, [2, 2, 2, 2, 2]]] as const) {
        const sum = (a: readonly number[]) => a.reduce((x, y) => x + y, 0)
        await servos(f)
        /** does what the step says, and gives how far outputs 1, 2 and 4 went for it */
        const step = async (n: number, mode: string, reading: string, act: () => Promise<void> | void) => {
          await expect(question).toContainText(`${sum(counts.slice(0, n - 1)) + 1} of ${sum(counts)}`)
          await b.client.call('vehicle.setMode', { vehicle: b.key, mode })
          await expect(question).not.toContainText('Switch to')
          await sleep(600)
          const rest = outs()
          await act()
          await expect(view).toContainText(reading)
          await sleep(600)
          return outs().map((v, i) => (Math.abs(v - rest[i]!) < 25 ? 0 : Math.sign(v - rest[i]!)))
        }
        const yes = async (n: number) => {
          center()
          for (let i = 0; i < counts[n - 1]!; i++) await question.getByRole('button', { name: 'Yes' }).click()
        }
        let roll = await step(1, 'Manual', 'Roll stick100% right', () => { ch[ROLL] = 1900 })
        if (name === 'aileron') {
          await question.getByRole('button', { name: 'No, Reverse It' }).click()
          await expect.poll(() => Math.sign(out(1) - 1500)).toBe(-roll[0]!)
          await has(b, { SERVO1_REVERSED: 1 })
          roll = [-roll[0]!, roll[1]!, roll[2]!]
        }
        await yes(1)
        const pitch = await step(2, 'Manual', 'Pitch stick100% back', () => { ch[PITCH] = 1900 })
        await yes(2)
        const yaw = await step(3, 'Manual', 'Yaw stick100% right', () => { ch[YAW] = 1900 })
        await yes(3)
        // tilted by the trim of its level: ten degrees at most. The surfaces go against it.
        const trim = (axis: 'X' | 'Y', value: number) => b.write([{ name: `AHRS_TRIM_${axis}`, value }])
        const tiltRoll = await step(4, 'FBWA', '° right', () => trim('X', -0.15))
        await yes(4)
        await trim('X', 0)
        const tiltNose = await step(5, 'FBWA', '° nose up', () => trim('Y', -0.15))
        await yes(5)
        await trim('Y', 0)
        await expect(question.getByText('Every surface goes the right way.')).toBeVisible()
        // which outputs move, and elevons and a V-tail both ways with one stick and the same way with the other
        const r = roll[0]!, p = pitch[1]!, y = yaw[2]!
        if (name === 'aileron') expect([roll, pitch, yaw]).toEqual([[r, 0, 0], [0, p, 0], [0, 0, y]])
        if (name === 'elevon') expect([roll, pitch, yaw]).toEqual([[r, -r, 0], [p, p, 0], [0, 0, y]])
        if (name === 'V-tail') expect([roll, pitch, yaw]).toEqual([[r, 0, 0], [0, p, p], [0, -y, y]])
        expect([r, p, y].includes(0)).toBe(false)
        for (const i of [0, 1]) {
          if (roll[i]) expect(tiltRoll[i]).toBe(-roll[i])
          if (pitch[i]) expect(tiltNose[i]).toBe(-pitch[i])
        }
      }

      view = await open(page, 'OSD')
      await expect(view).toContainText(/streams are slower than an OSD needs/)
      await view.getByRole('button', { name: 'Enable Telemetry' }).click()
      await expect(view.getByRole('status')).toContainText(/^Set on (one port|\d+ ports)\.$/, { timeout: 60_000 })
      for (const p of (await b.client.call('params.refresh', { vehicle: b.key })).filter((x) => /^(SR|MAV)\d+_(EXT_STAT|EXTRA|POSITION|RAW_|RC_CHAN)/.test(x.name))) expect(p.value, p.name).toBeGreaterThanOrEqual(2)

      view = await open(page, 'Camera Gimbal')
      await pick(page, view.getByRole('combobox', { name: 'Looks down and up: servo output' }), 'Output 9')
      await has(b, { SERVO9_FUNCTION: 7 })
      await fill(view.getByLabel('Down to (MNT1_PITCH_MIN)'), '-45')
      await choose(page, view, /^Mode at startup/, 'Neutral', 1)
      await has(b, { MNT1_PITCH_MIN: -45, MNT1_DEFLT_MODE: 1 })
      await expect.poll(() => out(9)).toBeGreaterThan(800)
      await b.client.call('vehicle.command', { vehicle: b.key, command: MAV_CMD.DO_MOUNT_CONTROL, params: [0, 0, 0, 0, 0, 0, 1], requireAck: true })
      const level = out(9)
      await fill(view.getByLabel(/^Neutral: .*Tilt/), '-30')
      await expect.poll(() => Math.abs(out(9) - level)).toBeGreaterThan(100)

      view = await open(page, 'FFT Setup')
      await b.write([{ name: 'LOG_BITMASK', value: 65535 + 0x80000 }])
      await fill(view.getByLabel(/^Samples in a batch/), '2048')
      await has(b, { INS_LOG_BAT_CNT: 2048 })
      await expect(view.getByLabel(/^Samples in a batch/)).toHaveValue('2048')
      await expect(view.getByRole('button', { name: 'Turn It Off' })).toHaveCount(0)
      await view.getByRole('checkbox', { name: 'IMU1' }).click()
      // raw IMU data leaves batches no room
      await view.getByRole('button', { name: 'Turn It Off' }).click()
      await has(b, { INS_LOG_BAT_MASK: 1, LOG_BITMASK: 65535 })

      view = await open(page, 'ADSB')
      await choose(page, view, /ADSB_TYPE/, /MAVLink/i, 1)
      await has(b, { ADSB_TYPE: 1 })
      await expect(view.getByText('Farthest away')).toBeVisible({ timeout: 15_000 })
      await fill(view.getByLabel(/ADSB_LIST_RADIUS/), '8000')
      await view.getByRole('checkbox', { name: 'Avoid other aircraft' }).click()
      await fill(view.getByLabel(/AVD_W_TIME/), '35')
      await has(b, { ADSB_LIST_RADIUS: 8000, AVD_ENABLE: 1, AVD_W_TIME: 35 })
      // the vehicle tells of the simulator's aircraft now; its transponder has no name to give
      await b.until('it hears aircraft', async () => (await b.client.call('inspector.last', { vehicle: b.key, msgid: MSG_ID.ADSB_VEHICLE })) !== null)
      await view.getByRole('button', { name: 'Read from the transponder' }).click()
      await expect(view.getByText("The transponder hasn't answered.")).toBeVisible({ timeout: 10_000 })
      // and it does not arm with batches that were turned on since it started
      await b.write([{ name: 'AVD_ENABLE', value: 0 }, { name: 'INS_LOG_BAT_MASK', value: 0 }])

      await page.keyboard.press('ControlOrMeta+l')
      const lrh = page.getByRole('dialog', { name: 'LRH Dashboard' }), banner = lrh.locator('.lrh-banner'), stat = async (name: string) => Number(/[\d.]+/.exec((await lrh.locator(`[data-stat="${name}"]`).innerText()).replaceAll(',', ''))?.[0] ?? NaN)
      await expect(banner).toContainText('after a few seconds of flying')
      await b.until('it arms in Takeoff', async () => (await b.client.call('vehicle.setMode', { vehicle: b.key, mode: 'Takeoff' })).outcome === 'accepted'
        && (b.state.armed === true || (await b.client.call('vehicle.arm', { vehicle: b.key, arm: true, force: false })).outcome === 'accepted'))
      await b.until('it is away from home', () => Number(b.state.DistToHome) > 150, 60_000)
      await expect(banner).toHaveClass(/ ok$/)
      await expect(banner).toContainText('× the distance to home')
      expect(await stat('Distance to home')).toBeCloseTo(Number(b.state.DistToHome) / 1000, 0)
      // a battery that is nearly empty, by what is left for so many times the way home
      for (const [level, text, times] of [['close', 'Getting close', 1.15], ['short', 'NOT ENOUGH RANGE TO GET HOME', 0.5]] as const) {
        await expect(async () => {
          const left = times * (Number(b.state.DistToHome) / 1000) * (await stat('Efficiency (60 s)'))
          await b.write([{ name: 'BATT_CAPACITY', value: Math.round(Number(b.state.battery_usedmah) + left) }])
          await expect(banner).toHaveClass(new RegExp(` ${level}$`), { timeout: 1000 })
          await expect(banner).toContainText(text, { timeout: 500 })
        }).toPass({ timeout: 40_000 })
      }
    } finally {
      radio.stop()
      await b.stop()
    }
  })
})

test.describe('a helicopter', () => {
  test.use({ vehicle: { vehicle: 'heli', speedup: 3 } })
  test('Heli Setup shows what it has, moves its servos by hand, and writes', async ({ page, sitl }) => {
    test.setTimeout(180_000)
    const b = new Bench()
    try {
      await connect(page, sitl)
      await b.connect(sitl.port + 2)
      await setup(page)
      const view = await open(page, 'Heli Setup')
      for (const card of ['Swashplate', 'Collective', 'Manual servo mode', 'Rotor speed', 'Collective in Stabilize', 'Tail', 'Other settings']) await expect(view.getByText(card, { exact: true }).first()).toBeVisible()
      const servos = () => [1, 2, 3].map((n) => Number(b.state[`ch${n}out`]))
      const all = (at: number) => b.until(`its three swashplate servos are at ${at}`, () => servos().every((v) => Math.abs(v - at) < 8), 15_000)
      const byHand = async (name: string, value: number) => {
        const button = view.getByRole('button', { name, exact: true })
        if (await button.isVisible()) await button.click()
        else await choose(page, view, /H_SV_MAN/, name, value)
        await has(b, { H_SV_MAN: value })
      }
      await byHand('Max collective', 2)
      await expect(view.getByText(/The servos are moved by hand/)).toBeVisible()
      await all(await b.read('H_COL_MAX'))
      await fill(view.getByLabel('Highest collective', { exact: true }), '1700')
      await has(b, { H_COL_MAX: 1700 })
      await all(1700)
      await byHand('Min collective', 4)
      await all(await b.read('H_COL_MIN'))
      await byHand('Disabled', 0)
      // what goes with another rotor mode and tail comes with it
      await expect(view.getByText('Governor', { exact: true })).toHaveCount(0)
      await choose(page, view, /H_RSC_MODE/, /AutoThrottle|Governor/i, 4)
      await has(b, { H_RSC_MODE: 4 })
      await expect(view.getByText('Governor', { exact: true })).toBeVisible()
      await fill(view.getByLabel(/H_RSC_RAMP_TIME/), '12')
      await fill(view.getByLabel('MAX of output 4', { exact: true }), '1850')
      await has(b, { H_RSC_RAMP_TIME: 12, SERVO4_MAX: 1850 })
    } finally {
      await b.stop()
    }
  })
})

test.describe('an antenna tracker', () => {
  test.use({ vehicle: { vehicle: 'tracker', speedup: 3 } })
  test('its page writes its servos and gains, and turns it for a test', async ({ page, sitl }) => {
    test.setTimeout(180_000)
    const b = new Bench()
    try {
      await connect(page, sitl)
      await b.connect(sitl.port + 2)
      await setup(page)
      const view = await open(page, 'Antenna tracker')
      const card = (name: string) => view.locator('section, div.card').filter({ hasText: new RegExp(`^${name}`) }).first()
      await fill(card('Yaw servo').getByLabel(/^Min/), '1200')
      await fill(card('Pitch servo').getByLabel(/^Highest angle/), '60')
      await fill(card('Yaw gains').getByLabel(/^P /), '0.3')
      await has(b, { SERVO1_MIN: 1200, PITCH_MAX: 60, YAW2SRV_P: 0.3 })
      for (const [name, output, key, pulse] of [['Yaw servo', 1, 'Home', 1200], ['Yaw servo', 1, 'End', 1900], ['Pitch servo', 2, 'Home', 1100]] as const) {
        await card(name).getByRole('slider').press(key)
        await expect(card(name)).toContainText(`Move it to ${pulse} µs`)
        await card(name).getByRole('button', { name: 'Test', exact: true }).click()
        await b.until(`output ${output} is at ${pulse}`, () => Number(b.state[`ch${output}out`]) === pulse, 10_000)
        await expect(card(name)).toContainText(`${pulse}µsOutput ${output} now`)
      }
      await expect(page.getByRole('button', { name: 'Flight mode: Servo Test' })).toBeVisible()
      // no window came of it: nothing was refused
      await expect(page.getByRole('dialog').or(page.getByRole('alertdialog'))).toHaveCount(0)
    } finally {
      await b.stop()
    }
  })
})
