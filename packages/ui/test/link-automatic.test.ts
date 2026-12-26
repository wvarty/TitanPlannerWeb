/** The interface's part of what follows a connect by itself: the newer firmware notice and the AIS tooltip. TP MainV2.cs doConnect, FlightData.cs. */
import { afterEach, expect, it, vi } from 'vitest'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { vesselText } from '../src/map/airspace/ais.ts'
import { services } from '../src/stores/clients.ts'
import { checkNewerFirmware, noticeText, noticeTitle, showAgainKey } from '../src/stores/newer-firmware.tsx'
import { writeSetting } from '../src/stores/settings.ts'

afterEach(() => { vi.restoreAllMocks() })

it("words the notice as TP, and keeps 'Show me again' by version", () => {
  const n = { vehicleType: 'Copter', version: '4.6.2' }
  expect(noticeTitle(n)).toBe('New Firmware-Copter 4.6.2')
  expect(showAgainKey(noticeTitle(n))).toBe('SHOWAGAIN_New_Firmware_Copter_4_6_2')
  expect(noticeText(n)).toBe('New firmware available\nCopter 4.6.2\nPlease upgrade')
})

it('asks the services by the version string, and shows nothing once turned off for that version', async () => {
  const call = vi.spyOn(services, 'call').mockResolvedValue({ vehicleType: 'Copter', version: '4.6.2' } as never)
  writeSetting('SHOWAGAIN_New_Firmware_Copter_4_6_2', false)
  await checkNewerFirmware({ key: 'L/1/1', versionString: 'ArduCopter V4.5.7 (2a3dc4b7)' } as VehicleInfo)
  expect(call).toHaveBeenCalledWith('firmware.newer', { versionString: 'ArduCopter V4.5.7 (2a3dc4b7)' })
  writeSetting('SHOWAGAIN_New_Firmware_Copter_4_6_2', null)
})

it("shows a ship's MMSI, speed and turn rate", () => {
  expect(vesselText({ mmsi: 503123456, lat: 0, lng: 0, heading: 90, velocity: 599, turnRate: 50 })).toBe('MMSI: 503123456\nSpeed: 6 m/s\nTurnRate: 1')
})
