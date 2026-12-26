import { circleSurvey, splineCircle, textWaypoints, wpCircle } from '@tgcs/core/grid/circles.ts'
import type { PlanExtension } from '../context.ts'
import { askNumbers, type Ask } from './forms.tsx'

const start: Ask = { name: 'Angle of first point', value: 0, unit: '°', min: -360, max: 360 }
const toMeters = (shown: number, multiplier: number) => shown / multiplier
/** The numbers TP starts from are in the display's units, whichever those are. */
export const plan: PlanExtension = {
  entries: [
    {
      id: 'wpCircle', label: 'Create Wp Circle', icon: 'plan', in: ['advanced'],
      run: (p, at) => askNumbers('Create Wp Circle', {
        radius: { name: 'Radius', value: toMeters(50, p.units.dist.multiplier), unit: p.units.dist, min: 1, max: 100_000, decimals: 1 },
        points: { name: 'Points', value: 20, min: 2, max: 1000, hint: 'Number of points to generate Circle' },
        way: { name: 'Direction of circle', value: 1, min: -1, max: 1, choices: [{ value: 1, label: 'Clockwise' }, { value: -1, label: 'Counterclockwise' }] }, start,
      }, (a) => { p.addItems(wpCircle(at, { radius: a.radius, points: a.points, clockwise: a.way === 1, start: a.start, alt: p.settings.defaultAlt, frame: p.settings.altMode })) }),
    },
    {
      id: 'splineCircle', label: 'Create Spline Circle', icon: 'plan', in: ['advanced'],
      run: (p, at) => askNumbers('Create Spline Circle', {
        radius: { name: 'Radius', value: toMeters(50, p.units.dist.multiplier), unit: p.units.dist, min: 1, max: 100_000, decimals: 1 },
        min: { name: 'Min Alt', value: toMeters(5, p.units.alt.multiplier), unit: p.units.alt, min: -10_000, max: 100_000, decimals: 1 },
        max: { name: 'Max Alt', value: toMeters(20, p.units.alt.multiplier), unit: p.units.alt, min: -10_000, max: 100_000, decimals: 1 },
        step: { name: 'Alt step', value: toMeters(5, p.units.alt.multiplier), unit: p.units.alt, min: 0.1, max: 10_000, decimals: 1, hint: 'How far it climbs in a turn' }, start,
      }, (a) => {
        if (a.max < a.min) throw new Error('Max Alt is below Min Alt.')
        p.addItems(splineCircle(at, { ...a, frame: p.settings.altMode }))
      }),
    },
    {
      id: 'circleSurvey', label: 'Create Circle Survey', icon: 'cam', in: ['advanced'],
      run: (p, at) => askNumbers('Create Circle Survey', {
        low: { name: 'Start altitude', value: toMeters(10, p.units.alt.multiplier), unit: p.units.alt, min: -10_000, max: 100_000, decimals: 1 },
        high: { name: 'End altitude', value: toMeters(20, p.units.alt.multiplier), unit: p.units.alt, min: -10_000, max: 100_000, decimals: 1 },
        separation: { name: 'Separation', value: toMeters(2, p.units.alt.multiplier), unit: p.units.alt, min: 0.1, max: 10_000, decimals: 1, hint: 'How far one round is above the last' },
        radius: { name: 'Radius', value: toMeters(5, p.units.dist.multiplier), unit: p.units.dist, min: 1, max: 100_000, decimals: 1 },
        photos: { name: 'Photos', value: 50, min: 1, max: 1000, hint: 'In each round' },
        start: { ...start, name: 'Start heading' },
      }, (a) => {
        if (a.high < a.low) throw new Error('The end altitude is below the start altitude.')
        p.addItems(circleSurvey(at, { ...a, frame: p.settings.altMode }))
      }),
    },
    {
      id: 'text', label: 'Text', icon: 'plan', in: ['advanced'],
      run: (p, at) => askNumbers('Text', {
        size: { name: 'Size', value: 5, unit: 'm', min: 0.5, max: 10_000, decimals: 1, hint: 'The height of a letter' },
        rotation: { name: 'Rotation', value: 0, unit: '°', min: -360, max: 360, hint: 'Clockwise' },
      }, (a) => { p.addItems(textWaypoints(at, { text: a.text, size: a.size, rotation: a.rotation, alt: p.settings.defaultAlt, frame: p.settings.altMode })) }, { label: 'String' }),
    },
  ],
}
