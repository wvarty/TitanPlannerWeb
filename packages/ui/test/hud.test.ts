/** TP's HUD: what Titan (HudPainter.cs, HUD.Titan.cs) and Legacy (HUD.cs doPaint) work out before they draw. How they look: apps/desktop/tests/hud-states.spec.ts. */
import { describe, expect, test } from 'vitest'
import { defaultHudOptions, emptyHud, type HudData, type HudOptions } from '../src/hud/data.ts'
import { angleDiff, GRID_STEPS, groundGrid } from '../src/hud/geometry.ts'
import { courseMark, headingMarks as bar, ladder, layout as legacy, onBar, rate, slot, target } from '../src/hud/legacy/rules.ts'
import { batteryIcon, ekfIcon, gpsIcon, vibeIcon } from '../src/hud/legacy/icons.ts'
import { advance } from '../src/hud/legacy/text.ts'
import { flashes, titanFrame } from '../src/hud/titan/frame.ts'
import { distance, fit, fitItems, itemLabel, layout, lift, messageFit, rollingDigits, signed, tapeMarks, tapeSteps, targetShown, time } from '../src/hud/titan/rules.ts'

const flying = (more: Partial<HudData> = {}): HudData => ({ ...emptyHud, connected: true, linkQuality: 100, armed: true, mode: 'Auto', homeAlt: 584, groundspeed: 12, airspeed: 14, ...more })
const with_ = (more: Partial<HudOptions> = {}): HudOptions => ({ ...defaultHudOptions, ...more })
/** each character as wide as half its size */
const measure = (size: number, text: string) => Math.round(size) * 0.5 * text.length

test('headings across north', () => {
  expect([angleDiff(10, 350), angleDiff(350, 10), angleDiff(725, 0)]).toEqual([20, -20, 5])
})

describe('Titan', () => {
  test('starts as TP does: Titan, medium text, its theme, the green ground', () => {
    expect(defaultHudOptions).toMatchObject({ style: 'titan', textSize: 'medium', color: '#F8F8F8', target: '#FF911B', sky: ['#4A90C9', '#9DC4DB'], ground: ['#8BA51E', '#364205'] })
    expect(defaultHudOptions.hide.size).toBe(0)
  })
  test('shows less on a smaller HUD, and its text goes by the size chosen', () => {
    expect([[800, 600], [480, 270], [240, 135]].map(([w, h]) => layout(w!, h!, 'medium').detail)).toEqual(['full', 'compact', 'minimal'])
    const of = (size: 'large' | 'medium' | 'small') => layout(800, 600, size).small
    expect(of('large')).toBeCloseTo(3.57 * 6)
    expect([of('medium') / of('large'), of('small') / of('large')].map((v) => Number(v.toFixed(2)))).toEqual([0.85, 0.7])
    // never under what can be read
    expect(layout(200, 150, 'small')).toMatchObject({ text: 7.5, small: 7, large: 9 })
  })
  test('is gray without packets, says so, and flashes; with the port closed only gray', () => {
    const lost = titanFrame(flying({ linkQuality: 0 }), with_())
    expect(lost).toMatchObject({ live: false, connected: true, callouts: ['LINK LOST'] })
    expect(lost.systems[0]).toMatchObject({ text: 'LOST', alert: 2 })
    expect(titanFrame(flying({ lost: true }), with_())).toMatchObject({ live: false, connected: false })
    expect([flying({ linkQuality: 0 }), flying({ failsafe: true }), flying({ lost: true, failsafe: true }), flying()].map((d) => flashes(d, with_()))).toEqual([true, true, false, false])
    expect(flashes(flying({ failsafe: true }), with_({ style: 'legacy' }))).toBe(false)
  })
  test('the targets are the autopilot\u2019s only while it flies', () => {
    const d = { targetHeading: 90, targetSpeed: 15, targetAlt: 120, wpDist: 300 }
    expect(titanFrame(flying(d), with_())).toMatchObject({ targetHeading: 90, speed: { target: 15 }, alt: { target: 120 }, target: { label: 'WP', distance: 300, eta: 25 } })
    const down = titanFrame(flying({ ...d, armed: false }), with_())
    expect([down.targetHeading, down.speed.target, down.alt.target, down.prearm]).toEqual([undefined, undefined, undefined, 'not ready'])
    expect(titanFrame(flying({ ...d, atTarget: true }), with_()).target).toBeUndefined()
    expect(['Auto', 'RTL', 'Loiter', 'Guided', 'FBWA'].map((mode) => titanFrame(flying({ ...d, mode, wpno: 3 }), with_()).target!.label)).toEqual(['WP 3', 'RTL', 'LOITER', 'GUIDED', 'WP'])
  })
  test('the target goes once about there, and comes back only clear of it', () => {
    expect([[true, 100], [true, 63], [true, 62], [false, 70], [false, 75]].map(([was, m]) => targetShown(was as boolean, m as number, 50))).toEqual([true, true, false, false, true])
  })
  test('the cross-track error and the rate of turn are always there, but for HUD Items', () => {
    expect(titanFrame(flying({ xtrackError: 25, roll: 20 }), with_())).toMatchObject({ xtrack: 25 })
    expect(titanFrame(flying({ roll: 20 }), with_()).turn).toBeGreaterThan(5)
    expect(titanFrame(flying({ xtrackError: 25 }), with_({ hide: new Set(['xtrack']) })).xtrack).toBeUndefined()
  })
  test('the EKF, the vibration and the link in the color of how they are', () => {
    const rows = (more: Partial<HudData>) => titanFrame(flying(more), with_()).systems.map((r) => [r.text, r.alert])
    expect(rows({})).toEqual([['100%', 0], ['EKF', 0], ['VIB', 0]])
    expect(rows({ linkQuality: 79, ekf: 0.6, vibe: [0, 31, 0], load: 93 })).toEqual([['79%', 1], ['EKF', 1], ['VIB', 1], ['CPU 93%', 1]])
    expect(rows({ linkQuality: 49, ekf: 0.81, vibe: [61, 0, 0] })).toEqual([['49%', 2], ['EKF', 2], ['VIB', 2]])
    expect(titanFrame(flying(), with_({ icons: { vibe: { text: 'ORBIT', color: '#0f0' } } })).systems[2]).toMatchObject({ text: 'ORBIT', color: '#0f0' })
  })
  test('the user\u2019s items by their names, a string as typed', () => {
    const items = [{ name: 'timeInAir', label: '', value: '00:01:00' }, { name: 'battery_usedmah', label: 'Used: ', value: '12' }, { name: 'string', label: ' My plane ', value: '' }]
    expect(titanFrame(flying({ items }), with_()).items).toEqual([{ label: 'USED', value: '12' }, { label: 'My plane', value: undefined }, { label: 'TIME IN AIR', value: '00:01:00' }])
    expect([itemLabel('battery_usedmah: '), itemLabel('', 'timeInAir')]).toEqual(['BATTERY USEDMAH', 'TIME IN AIR'])
  })
  test('the items fit their column, the last line counting the rest', () => {
    const items = Array.from({ length: 6 }, (_, i) => ({ label: `ITEM ${i}`, value: '12.34' }))
    expect(fitItems(items, 200, 400, 18, measure)).toMatchObject({ size: 18, shown: 6, more: undefined })
    const tight = fitItems(items, 200, 60, 18, measure)!
    expect(tight).toMatchObject({ size: 7, shown: 3, more: '+3 MORE' })
    expect(fitItems(items, 10, 400, 18, measure)).toBeUndefined()
  })
  test('a message is made smaller in whole pixels, and only then cut short', () => {
    const l = { text: 20, small: 18 }
    expect(messageFit('Short', 400, l, measure)).toEqual({ text: 'Short', size: 20, width: 82 })
    const long = messageFit('PreArm: Compass not calibrated', 280, l, measure)
    expect(long.text).toBe('PreArm: Compass not calibrated')
    expect([long.size, long.width <= 280]).toEqual([16, true])
    const cut = messageFit('PreArm: Compass not calibrated, and much more besides', 200, l, measure)
    expect(cut.size).toBeCloseTo(14.4)
    expect(cut.text.endsWith('\u2026')).toBe(true)
    expect(fit(10, 'ABCDEF', 20, measure)).toBe('ABC\u2026')
  })
  test('a message is raised over the rows that it would cover', () => {
    const plate = { left: 0, top: 80, right: 100, bottom: 100 }
    expect(lift(plate, [{ left: 90, top: 95, right: 200, bottom: 110 }, undefined], 5)).toEqual({ left: 0, top: 70, right: 100, bottom: 90 })
    expect(lift(plate, [{ left: 120, top: 95, right: 200, bottom: 110 }], 5)).toBe(plate)
  })
  test('the tapes: steps of 1, 2 and 5, and nothing under zero for a speed', () => {
    expect(tapeSteps(10, { small: 12, unit: 5 })).toEqual({ major: 5, minor: 1 })
    expect(tapeMarks(3, 5, { major: 5, minor: 1 }, true).map((m) => m.value)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
    expect(tapeMarks(-3, 5, { major: 5, minor: 5 }, false)).toEqual([{ value: -5, major: true }, { value: -0, major: true }].map((m) => ({ ...m, value: m.value + 0 })))
  })
  test('the readout rests on the rounded value and rolls over at the half, nines and all', () => {
    const text = (v: number) => rollingDigits(v).filter((d) => d.row === 0).sort((a, b) => b.place - a.place).map((d) => d.text).join('')
    expect([12.3, 12.7, 0, -4, 199.4].map(text)).toEqual(['12', '13', '0', '-4', '199'])
    expect(rollingDigits(99.5).map((d) => [d.text, d.place, d.row])).toEqual([['9', 0, -0.5], ['0', 0, 0.5], ['9', 1, -0.5], ['0', 1, 0.5], ['1', 2, 0.5]])
  })
  test('texts as TP writes them', () => {
    expect([time(65), time(3725), signed(0.04), signed(-0.04), signed(-1.26)]).toEqual(['1:05', '1:02:05', '+0.0', '+0.0', '-1.3'])
    expect([distance(999.6, 'm'), distance(1234, 'm'), distance(5280, 'ft')]).toEqual(['1.0km', '1.2km', '1.0mi'].map((t, i) => (i ? t : '1000m')))
  })
})

describe('Legacy', () => {
  test('sizes in whole pixels', () => {
    expect(legacy(640, 480)).toMatchObject({ f: 17, ppd: 7, heading: 29, tape: { w: 64, h: 240, top: 120, bottom: 360, right: 576, notch: 10, tip: 6, arrow: 10 }, battery: { w: 28, h: 57 }, icon: { w: 42, h: 17, y: 458 } })
    expect([1, 2, 3].map((n) => slot(legacy(640, 480), n))).toEqual([595, 548, 501])
  })
  test('the ladder reaches from 29 under the pitch to 20 over it', () => {
    expect(ladder(0)).toEqual([-25, -20, -15, -10, -5, 0, 5, 10, 15, 20])
    expect(ladder(85).at(-1)).toBe(90)
  })
  test('the heading bar', () => {
    const marks = bar(90)
    expect(marks.filter((m) => m.label).map((m) => m.label)).toEqual(['30', 'NE', '60', '75', 'E', '105', '120', 'SE', '150'])
    expect(marks.find((m) => m.label === 'E')).toMatchObject({ at: 60, named: true })
    expect(bar(10).find((m) => m.label === 'N')!.at).toBe(50)
    expect([courseMark(90, 100), courseMark(350, 10), courseMark(90, 270)]).toEqual([70, 80, undefined])
    expect([onBar(100, 90), onBar(200, 90), onBar(290, 90)]).toEqual([{ at: 70, past: 0 }, { at: 120, past: 1 }, { at: 0, past: -1 }])
  })
  test('the bar for a tape\u2019s rate stops at 6, and comes to a point only past its slant', () => {
    expect(rate(6, 240, 16)).toEqual({ to: -120, peak: 16 })
    expect(rate(-60, 240, 16)).toEqual({ to: 120, peak: -16 })
    expect(rate(0.5, 240, 16)).toEqual({ to: -10, peak: 10 })
    expect(rate(0, 240, 16)).toEqual({ to: 0, peak: 0 })
  })
  test('where the autopilot is going', () => {
    const at = (mode: string, wpDist: number, distUnit = 'm') => target({ mode, wpno: 5, wpDist, distUnit })
    expect([at('Auto', 620.9), at('RTL', 12_400), at('Loiter', 10_560, 'ft'), at('Guided', 0), at('FBWA', 1)].map((t) => `${t.label} ${t.text}`)).toEqual(['WP 5 620m', 'H 12.4km', '\u21bb 2mi', 'G 0m', 'WP 1m'])
  })
  test('the pictures change where TP changes them', () => {
    expect([76, 75, 51, 26, 25].map(batteryIcon)).toEqual(['batt_4', 'batt_3', 'batt_3', 'batt_2', 'batt_1'])
    expect([0, 1, 3, 6, 9].map(gpsIcon)).toEqual(['nogps_wide', 'nofix_wide', '3dfix_wide', 'rtkfixed_wide', 'unknown'])
    expect([0.5, 0.51, 0.81].map(ekfIcon)).toEqual(['ekf_green', 'ekf_yellow', 'ekf_red'])
    expect([[30, 30, 30], [0, 31, 0], [61, 0, 0]].map(vibeIcon)).toEqual(['vibe_green', 'vibe_yellow', 'vibe_red'])
  })
  test('a character is as wide as its ink and 2 px, and a space a 150th of the HUD', () => {
    expect(advance(9.6, 15, 600)).toBeCloseTo((11 * 15) / 20)
    expect(advance(0, 15, 600)).toBeCloseTo((6 * 15) / 20)
  })
})

describe('the grid on the ground (TP HudPainter.cs DrawGroundGrid)', () => {
  const g = { H: 540, ppd: 6 }
  const draw = (d: Partial<Parameters<typeof groundGrid>[1]>) => {
    const points = new Map<number, [number, number][]>()
    const { odd } = groundGrid(g, { pitch: 0, heading: 0, north: 0, east: 0, height: 100, ...d }, (step) => {
      const to = points.get(step) ?? []
      points.set(step, to)
      const add = (x: number, y: number) => { to.push([x, y]) }
      return { moveTo: add, lineTo: add }
    })
    return { odd, steps: [...points.keys()], points: [...points.values()].flat() }
  }
  test('lies under the horizon, which goes with the pitch', () => {
    const level = draw({}).points, up = draw({ pitch: 10 }).points
    expect(Math.min(...level.map(([, y]) => y))).toBeGreaterThan(0)
    expect(Math.min(...up.map(([, y]) => y)) - Math.min(...level.map(([, y]) => y))).toBeCloseTo(10 * g.ppd)
    // straight down is 90 degrees under it
    expect(Math.max(...level.map(([, y]) => y))).toBeCloseTo(90 * g.ppd)
  })
  test('is fixed to the ground: the same again one pair of lines on, and other in between', () => {
    // at 100 m its lines are 64 m apart
    expect(draw({ north: 128 }).points).toEqual(draw({}).points)
    expect(draw({ north: 20 }).points).not.toEqual(draw({}).points)
  })
  test('every other line fades out as the spacing is about to double', () => {
    expect(draw({ height: 80 }).odd).toBeCloseTo(1)
    expect(draw({ height: 159.9 }).odd).toBeLessThan(0.01)
    expect(Math.max(...draw({}).steps)).toBeLessThanOrEqual(2 * GRID_STEPS + 1)
  })
  test('is not drawn without a place', () => {
    expect(draw({ north: NaN, east: NaN }).points).toEqual([])
  })
})
