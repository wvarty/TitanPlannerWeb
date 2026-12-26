import { beforeEach, describe, expect, it } from 'vitest'
import { isSent } from '../src/components/Slide.tsx'
import { typed } from '../src/components/Pad.tsx'
import { askSlide, followTouch, useTouchState } from '../src/shell/touch/state.ts'
import { formOf } from '../src/stores/form.ts'
import { useVehicles } from '../src/stores/vehicles.ts'

describe('touch', () => {
  beforeEach(() => useVehicles.setState({ selected: 'a/1/1' }))
  it('is laid out by the pointer and the shorter side, or as it was chosen', () => {
    expect(formOf('Auto', false, 412, 915)).toBe('desktop')
    expect(formOf('Auto', true, 915, 412)).toBe('phone')
    expect(formOf('Auto', true, 960, 600)).toBe('tablet')
    expect(formOf('Desktop', true, 412, 915)).toBe('desktop')
    expect(formOf('Touch', false, 1280, 800)).toBe('tablet')
  })
  it('sends only what was slid to the end', () => {
    expect(isSent(89, 100)).toBe(false)
    expect(isSent(90, 100)).toBe(true)
    expect(isSent(0, 0)).toBe(false)
  })
  it('types a number', () => expect(typed('1', '2')).toBe('12'))
  it('drops what was asked for one vehicle when another is chosen, and by the next question', async () => {
    const stop = followTouch()
    const first = askSlide('Slide to RTL'), second = askSlide('Slide to Auto')
    expect(await first).toBe(false)
    useVehicles.setState({ selected: 'b/1/1' })
    expect(await second).toBe(false)
    expect(useTouchState.getState().ask).toBeUndefined()
    const third = askSlide('Slide to Auto')
    useTouchState.getState().ask!.done(true)
    expect(await third).toBe(true)
    stop()
  })
})
