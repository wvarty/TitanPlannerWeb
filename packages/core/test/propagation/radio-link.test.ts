import { describe, expect, it } from 'vitest'
import { qualityAt, RADIO_POWERS, RadioLink, rssiAt } from '../../src/propagation/radio-link.ts'

/** 0.5 is no fading */
const steady = () => 0.5
describe('a simulated radio link', () => {
  it('weakens with the distance: 6 dB for twice as far, and 12 where the ground takes its part', () => {
    // 20 dBm + 4 dBi - 91.7 dB of free space
    expect(rssiAt(20, 1000, 100)).toBeCloseTo(-67.7, 1)
    expect(rssiAt(20, 1000, 100) - rssiAt(20, 2000, 100)).toBeCloseTo(6, 1)
    expect(rssiAt(20, 20_000, 100) - rssiAt(20, 40_000, 100)).toBeCloseTo(12, 1)
    const all = [0, 10, 100, 1000, 5000, 10_000, 30_000, 100_000].map((m) => rssiAt(20, m, 100))
    expect(all).toEqual(all.toSorted((a, b) => b - a))
  })
  it('is weaker lower down, and stronger with more power', () => {
    expect(rssiAt(20, 10_000, 100) - rssiAt(20, 10_000, 10)).toBeGreaterThan(10)
    expect(rssiAt(30, 10_000, 100) - rssiAt(20, 10_000, 100)).toBeCloseTo(10, 6)
  })
  it('loses packets only near the weakest it hears', () => {
    expect([-100, -106, -111, -116].map((rssi) => qualityAt(rssi, -111))).toEqual([100, 100, 50, 0])
  })
  it('is reported as the firmware does, and as lost once it is out of reach', () => {
    const link = new RadioLink({ power: 100 }, steady)
    expect(link.stats(1000, 100)).toMatchObject({ flags: 1 | 32, rx_LQ_rc: 100, rx_LQ_ser: 255, tx_LQ_ser: 100, rx_rssi1: 68, rx_rssi2: 255, rx_snr1: 12, tx_rssi1: 68, rx_snr2: 127 })
    expect(link.stats(200_000, 100)).toMatchObject({ rx_LQ_rc: 0, tx_LQ_ser: 0, rx_rssi1: 0, rx_rssi2: 0, rx_snr1: 127 })
    expect(link.information()).toMatchObject({ type: 5, mode: 6, tx_power: 20, rx_power: 127, tx_frame_rate: 200, rx_frame_rate: 100, mode_str: '200HzF', band_str: 'FCC915', rx_receive_sensitivity: 111 })
  })
  it('reaches further with more power', () => {
    const reach = (power: number) => {
      const link = new RadioLink({ power }, steady)
      let km = 1
      while (link.stats(km * 1000, 100).rx_LQ_rc! >= 50) km++
      return km
    }
    const all = RADIO_POWERS.map(([mw]) => reach(mw))
    expect(all).toEqual(all.toSorted((a, b) => a - b))
    // 100 mW, 100 m up: tens of kilometers
    expect(reach(100)).toBeGreaterThan(20)
    expect(reach(100)).toBeLessThan(60)
  })
})
