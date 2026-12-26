/**
 * A TitanLRS link at 900 MHz, by where the vehicle is: what the transmitter of a simulated vehicle reports. Not in TP.
 * Its powers and sensitivity are the firmware's (TitanLRS src/common.cpp for the LR1121, tx_mavlink.cpp powerLevelsDbm).
 */
import { MLRS_RADIO_LINK_STATS_FLAGS, MLRS_RADIO_LINK_TYPE } from '../mavlink/generated/enums.ts'
import type { MavMessages } from '../mavlink/payload.ts'

/** mW, and what the firmware calls each in dBm */
export const RADIO_POWERS = [[10, 10], [25, 14], [50, 17], [100, 20], [250, 24], [500, 27], [1000, 30], [2000, 33]] as const
/** mW */
export interface RadioOptions { power: number }
export const radioDefaults: RadioOptions = { power: 100 }
/** 200 Hz Full: the firmware's number of that rate (RATE_LORA_900_200HZ_8CH) and its name, and the weakest it hears in dBm */
const HZ = 200, MODE = 6, NAME = '200HzF', WEAKEST = -111

const MHZ = 915
/** dBi, at each end */
const GAIN = 2
/** meters over the ground the transmitter is held, and the least a vehicle's antenna is */
const HELD = 1.5, LEAST = 0.3
/** a receiver's input is full */
const STRONGEST = -20
/** of 500 kHz, with a noise figure of 6 dB: -174 + 10 log 500000 + 6 */
const NOISE = -111
/** dB: LoRa's reading goes no higher */
const BEST_SNR = 12

/** dBm at the other end, `ground` meters away and `height` over where the transmitter is. */
export function rssiAt(dbm: number, ground: number, height: number): number {
  const up = Math.max(LEAST, height), way = Math.max(1, Math.hypot(ground, up - HELD))
  const free = 32.44 + 20 * Math.log10(way / 1000) + 20 * Math.log10(MHZ)
  // far out, what the ground reflects takes most of it away, the more the lower it flies: the two-ray model
  const reflected = 40 * Math.log10(way) - 20 * Math.log10(up * HELD)
  return Math.min(STRONGEST, dbm + 2 * GAIN - Math.max(free, reflected))
}
/** Percent of the packets that arrive: all of them some dB over the weakest it hears, half of them at it. */
export const qualityAt = (rssi: number, weakest: number): number => Math.round(100 / (1 + Math.exp(-1.5 * (rssi - weakest))))

const powerOf = (o: RadioOptions) => RADIO_POWERS.find(([mw]) => mw === o.power) ?? RADIO_POWERS[3]

/** The two messages, filled in as src/tx_mavlink.cpp does for one antenna at each end. */
export class RadioLink {
  readonly #options: RadioOptions
  readonly #random: () => number
  #up = 0
  #down = 0
  constructor(options: RadioOptions, random: () => number = Math.random) {
    this.#options = options
    this.#random = random
  }
  /** A few dB that come and go, a little with each report. */
  #fade(was: number): number {
    return was * 0.9 + (this.#random() + this.#random() - 1) * 1.6
  }
  stats(ground: number, height: number): Partial<MavMessages['MLRS_RADIO_LINK_STATS']> {
    const [, dbm] = powerOf(this.#options)
    this.#up = this.#fade(this.#up)
    this.#down = this.#fade(this.#down)
    const end = (fade: number) => {
      const rssi = Math.min(STRONGEST, Math.round(rssiAt(dbm, ground, height) + fade))
      return { lq: qualityAt(rssi, WEAKEST), rssi: Math.min(254, -rssi), snr: Math.max(-30, Math.min(BEST_SNR, rssi - NOISE)) }
    }
    const up = end(this.#up), down = end(this.#down), linked = up.lq > 0 && down.lq > 0
    const F = MLRS_RADIO_LINK_STATS_FLAGS
    return {
      flags: F.RSSI_DBM | F.TX_TRANSMIT_ANTENNA1, rx_LQ_rc: linked ? up.lq : 0, rx_LQ_ser: 255, tx_LQ_ser: linked ? down.lq : 0,
      rx_rssi1: linked ? up.rssi : 0, rx_rssi2: linked ? 255 : 0, rx_snr1: linked ? up.snr : 127, rx_snr2: 127,
      tx_rssi1: linked ? down.rssi : 0, tx_rssi2: linked ? 255 : 0, tx_snr1: linked ? down.snr : 127, tx_snr2: 127,
    }
  }
  information(): Partial<MavMessages['MLRS_RADIO_LINK_INFORMATION']> {
    const [, dbm] = powerOf(this.#options)
    return {
      type: MLRS_RADIO_LINK_TYPE.EXPRESSLRS, mode: MODE, tx_power: dbm, rx_power: 127,
      // every second packet is the vehicle's, as in MAVLink mode
      tx_frame_rate: HZ, rx_frame_rate: HZ / 2, mode_str: NAME, band_str: 'FCC915', tx_receive_sensitivity: -WEAKEST, rx_receive_sensitivity: -WEAKEST,
    }
  }
}
