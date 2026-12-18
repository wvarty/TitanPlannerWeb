import { describe, expect, it } from 'vitest'
import { Rig } from './vehicle.ts'

/** TP MissionPlannerTests/ArduPilot/CurrentStateTests.cs */
describe('CurrentStateTests', () => {
  const flying = (current: number, battery_voltage: number, groundspeed: number) =>
    Object.assign(new Rig().cs, { current, battery_voltage, groundspeed })

  it('EfficiencyIsTheDrawOverTheGroundSpeed', () => {
    // 10 A and 222 W at 20 m/s (72 km/h)
    const cs = flying(10, 22.2, 20)
    expect(cs.battery_mahperkm).toBeCloseTo(10000 / 72, 9)
    expect(cs.battery_whperkm).toBeCloseTo(222 / 72, 6)
  })
  it('EfficiencyFollowsTheLastValues', () => {
    const cs = flying(10, 22.2, 20)
    cs.current = 5
    expect(cs.battery_mahperkm).toBeCloseTo(5000 / 72, 9)
    cs.groundspeed = 10
    expect(cs.battery_mahperkm).toBeCloseTo(5000 / 36, 9)
  })
  it('EfficiencyIsZeroWhenNotMoving', () => {
    const cs = flying(10, 22.2, 0.5)
    expect(cs.battery_mahperkm).toBe(0)
    expect(cs.battery_whperkm).toBe(0)
    expect(cs.battery_kmleft).toBe(0)
  })
})
