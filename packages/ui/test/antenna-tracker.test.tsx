import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import AntennaTracker, { testPulse } from '../src/setup/pages/optional/AntennaTracker.tsx'
import { pages } from '../src/setup/pages/optional/optional.page.ts'

describe('the antenna tracker\'s page', () => {
  it('is drawn', () => {
    const html = renderToString(createElement(AntennaTracker))
    for (const text of ['Yaw servo', 'Pitch servo', 'Yaw gains', 'Pitch gains', 'Tracker']) expect(html).toContain(text)
  })
  it('shows for a tracker alone', () => {
    const shown = (firmware: VehicleInfo['firmware']) => pages.find((p) => p.id === 'tracker')!.shown!({ connected: true, firmware, params: new Map() } as never)
    expect([shown('ArduTracker'), shown('ArduPlane')]).toEqual([true, false])
  })
  it('a test moves the servo within its limits, the other way round where it is reversed: TP TestPulse', () => {
    expect([testPulse(0, 1100, 1900, false), testPulse(100, 1100, 1900, false), testPulse(25, 1100, 1900, true)]).toEqual([1100, 1900, 1700])
  })
})
