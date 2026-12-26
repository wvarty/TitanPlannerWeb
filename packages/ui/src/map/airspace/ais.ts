import { create } from 'zustand'
import type { AisVessel } from '@tgcs/core/api/ais.ts'
import { link } from '../../stores/index.ts'

/** The ships vehicles have told of, as the link host last said: once a second while there are any. TP AIS.Vessels. */
export const useAis = create<{ vessels: AisVessel[] }>(() => ({ vessels: [] }))
link.on('ais', (vessels) => { useAis.setState({ vessels }) })
link.onAttach(() => { link.call('ais.vessels', {}).then((vessels) => { useAis.setState({ vessels }) }, () => {}) })

/**
 * TP FlightData.cs's tooltip of a ship. TP divides as integers, so 5.99 m/s says 5; here it is rounded. AIS_VESSEL's velocity
 * is in cm/s and its turn rate in cdeg/s, as MAVLink's common.xml has them.
 */
export const vesselText = (v: AisVessel): string =>
  `MMSI: ${v.mmsi}\nSpeed: ${Math.round(v.velocity / 100)} m/s\nTurnRate: ${Math.round(v.turnRate / 100)}`
