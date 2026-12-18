import { describe, expect, it } from 'vitest'
import { ACCEL_SUCCESS, ACCEL_FAILED, AccelCalibration } from '../../src/setup/accel-cal.ts'
import { barText, CompassTracker, isOpen, isRunning, needsReboot, noteOf, rebootText, tell } from '../../src/setup/compass-cal.ts'
import { coverage, fitEllipsoid, fitSphere, MagSamples, withoutOutliers, type Vec } from '../../src/setup/mag-fit.ts'
import type { MavMessages } from '../../src/mavlink/generated/messages.ts'

describe('accelerometers', () => {
  it('asks for each position once it is confirmed, and ends as the vehicle says', () => {
    const c = new AccelCalibration(0)
    // the last one's end is still said
    expect(c.asked(ACCEL_SUCCESS, 100)).toBeUndefined()
    c.asked(1, 1000)
    expect(c.step).toEqual({ pos: 1, ready: true })
    c.confirm(2000)
    // on its way already
    c.asked(1, 3000)
    expect(c.step.ready).toBe(false)
    // it didn't hear: asks again
    c.asked(1, 3600)
    expect(c.step.ready).toBe(true)
    c.asked(2, 4000)
    expect(c.step).toEqual({ pos: 2, ready: true })
    expect(c.asked(ACCEL_SUCCESS, 5000)).toMatchObject({ ok: true })
    expect(c.asked(ACCEL_FAILED, 5000)).toMatchObject({ ok: false })
    expect(c.gone(44_000)).toBeUndefined()
    expect(c.gone(46_000)!.text).toMatch(/^Nothing was heard/)
  })
  it('goes by the vehicle’s words where it asks with none of the numbers', () => {
    const c = new AccelCalibration(0)
    c.said('Place vehicle level and press any key.')
    expect(c.step).toEqual({ pos: 0, ready: true, said: 'Place vehicle level and press any key.' })
    expect(c.said('Calibration successful')).toMatchObject({ ok: true })
    expect(c.said('Calibration FAILED')).toMatchObject({ ok: false })
    expect(c.said('Accel calibration cancelled')!.text).toMatch(/was armed/)
  })
})
describe('compasses', () => {
  const progress = (id: number, pct: number, attempt = 1) => ({ compass_id: id, completion_pct: pct, attempt }) as MavMessages['MAG_CAL_PROGRESS']
  const report = (id: number, status: number, autosaved = 1) => ({ compass_id: id, cal_status: status, autosaved, fitness: 4.26, ofs_x: 12, ofs_y: -30, ofs_z: 5 }) as MavMessages['MAG_CAL_REPORT']
  it('are followed from start to reboot', () => {
    const t = new CompassTracker(), s = t.state
    t.started(0)
    expect([isRunning(s, 0), noteOf(s, 6000)]).toEqual([true, 'The vehicle says nothing of a calibration. Check that a compass is connected and in use.'])
    t.progress(progress(0, 40), 1000)
    t.progress(progress(1, 10, 2), 1000)
    expect(s.compasses.map(barText)).toEqual(['40%', 'Attempt 2, 10%', 'Stopped'])
    t.report(report(0, 4), 2000)
    expect(tell(s.compasses[0]!, 2000)).toBe('Fitness 4.3 (lower is better), offsets 12, -30, 5')
    expect([isOpen(s, 2000), needsReboot(s, 2000)]).toEqual([true, false])
    // one that failed is tried again
    t.report(report(1, 7, 0), 3000)
    expect(tell(s.compasses[1]!, 3000)).toMatch(/^The last try failed: the field around it/)
    t.progress(progress(1, 5, 3), 4000)
    expect(tell(s.compasses[1]!, 4000)).toMatch(/^The last try failed/)
    t.report(report(1, 4), 5000)
    expect([isOpen(s, 5000), needsReboot(s, 5000), rebootText(s)]).toEqual([false, true, "The calibration is saved. The vehicle doesn't arm until it has been rebooted."])
    t.rebooted(6000)
    // what it still says until it goes down
    expect(t.report(report(1, 4), 7000)).toBe(false)
    expect(needsReboot(s, 7000)).toBe(false)
  })
  it('keep what they had when it is canceled', () => {
    const t = new CompassTracker()
    t.started(0)
    t.progress(progress(0, 40), 1000)
    t.end(false, 2000)
    expect(t.progress(progress(0, 41), 2500)).toBe(false)
    expect([needsReboot(t.state, 3000), rebootText(t.state)]).toEqual([true, "Nothing was changed, but the vehicle doesn't arm until it has been rebooted."])
  })
})
describe('the fit', () => {
  const directions = Array.from({ length: 300 }, (_, i): Vec => {
    const z = 1 - (2 * (i + 0.5)) / 300, a = i * Math.PI * (3 - Math.sqrt(5)), r = Math.sqrt(1 - z * z)
    return [r * Math.cos(a), r * Math.sin(a), z]
  })
  it('finds the middle of a sphere', () => {
    const fit = fitSphere(directions.map(([x, y, z]): Vec => [450 * x + 120, 450 * y - 80, 450 * z + 33]))
    expect(fit.offsets.map((v) => Math.round(v * 100) / 100)).toEqual([-120, 80, -33])
    expect(fit.radius).toBeCloseTo(450, 3)
    expect(fit.error).toBeLessThan(1e-3)
    expect(coverage(directions.map(([x, y, z]): Vec => [450 * x + 120, 450 * y - 80, 450 * z + 33]), fit)).toBe(20)
  })
  it('finds an ellipsoid whose middle is not 0, which TP’s does not', () => {
    const data = directions.map(([x, y, z]): Vec => [500 * x + 200, 450 * y - 100, 400 * z + 50])
    const fit = fitEllipsoid(data)
    expect(fit.error).toBeLessThan(0.01)
    expect(fit.offsets.map(Math.round)).toEqual([-200, 100, -50])
    const [a, b, c] = fit.diagonals!
    expect(b / a).toBeCloseTo(500 / 450, 3)
    expect(c / a).toBeCloseTo(500 / 400, 3)
  })
  it('takes three readings from about the same place, and leaves the strongest sixteenth out', () => {
    const s = new MagSamples()
    expect([1, 2, 3, 4].map((i) => s.add([100 + i, 100, 100]))).toEqual([true, true, true, false])
    expect(s.add([0, 0, 0])).toBe(false)
    expect(s.sane).toBe(false)
    expect(withoutOutliers(Array.from({ length: 32 }, (_, i): Vec => [i, 0, 0]))).toHaveLength(30)
  })
})
