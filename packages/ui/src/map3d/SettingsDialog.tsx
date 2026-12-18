import { useState } from 'react'
import { Button, Checkbox, Dialog, Labeled, NumberField, type DialogProps } from '../components/index.ts'
import { desktop, writeSetting } from '../stores/index.ts'
import { COLOR, defaults, keys, readMap3D, toArgb, type Map3DSettings } from './settings.ts'

type Flag = { [K in keyof Map3DSettings]: Map3DSettings[K] extends boolean ? K : never }[keyof Map3DSettings]
type Amount = { [K in keyof Map3DSettings]: Map3DSettings[K] extends number ? K : never }[keyof Map3DSettings]
const amounts: [Amount, string, { min: number; max: number; step: number; decimals: number; unit?: string }][] = [
  ['cameraDist', 'Camera Dist', { min: 0.1, max: 100, step: 0.05, decimals: 2, unit: 'm' }], ['cameraHeight', 'Camera Height', { min: -100, max: 100, step: 0.05, decimals: 2, unit: 'm' }],
  ['fov', 'Camera FoV', { min: 30, max: 120, step: 5, decimals: 0, unit: '°' }], ['scale', 'Model Scale (m)', { min: 0.1, max: 10, step: 0.1, decimals: 2 }],
  ['markerSize', 'Marker Size', { min: 10, max: 500, step: 5, decimals: 0, unit: 'm' }], ['adsbSize', 'ADSB Size', { min: 50, max: 2000, step: 50, decimals: 0, unit: 'm' }],
  ['clouds', 'Cloud Density', { min: 0, max: 100, step: 10, decimals: 0, unit: '%' }],
]
const flags: [Flag, string][] = [
  ['heading', 'Heading Line (Red)'], ['navBearing', 'Nav Bearing Line (Orange)'], ['gpsHeading', 'GPS Heading Line (Black)'], ['turnRadius', 'Turn Radius Arc (Pink)'], ['trail', 'Flight Path Trail'],
  ['fpv', 'FPV Mode'], ['smooth', 'Smooth Movement'], ['hud', 'HUD Overlay'], ['nerds', 'Stats For Nerds'],
]
export function saveMap3D(s: Partial<Map3DSettings>): void {
  for (const [name, value] of Object.entries(s)) writeSetting(...(name === 'color' ? [COLOR, toArgb(value as string)] as const : [keys[name as keyof typeof keys], value] as const))
}

/** TP Map3DSettingsDialog.cs */
export function Map3DSettingsDialog({ onClose, at }: { onClose(): void; at?: DialogProps['at'] }) {
  const [s, setS] = useState(readMap3D)
  const set = (change: Partial<Map3DSettings>) => setS((was) => ({ ...was, ...change }))
  const pick = async () => {
    const path = await desktop.call('file.choosePath', { title: 'Select Plane STL File', filters: [{ name: 'STL Files', extensions: ['stl'] }], directory: false })
    if (path) set({ stlPath: path })
  }
  const save = (what: Map3DSettings) => {
    saveMap3D(what)
    onClose()
  }
  return (
    <Dialog title="3D Map Settings" width={520} onClose={onClose} {...(at && { at })}
      footer={<>
        <Button onClick={() => save({ ...defaults })} tip="Puts every setting of the 3D map back as it was at first">Reset</Button>
        <span className="grow" />
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={() => save(s)}>Save</Button>
      </>}>
      <div className="m3dset">
        {amounts.map(([name, label, o]) => (
          <Labeled key={name} label={label}>
            <NumberField value={s[name]} onChange={(v) => set({ [name]: v })} {...o} steppers aria-label={label} disabled={s.fpv && (name === 'cameraDist' || name === 'cameraHeight')} />
          </Labeled>
        ))}
        <Labeled label="Model Color"><input type="color" value={s.color.toLowerCase()} aria-label="Model Color" onChange={(e) => set({ color: e.target.value.toUpperCase() })} /></Labeled>
        <Labeled label="STL File">
          <div className="fx g6">
            <Button onClick={() => void pick()} tip={s.stlPath || 'The model of the vehicle’s type'} style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.stlPath ? s.stlPath.split(/[\\/]/).at(-1) : 'Default'}</Button>
            {s.stlPath && <Button onClick={() => set({ stlPath: '' })}>Default</Button>}
          </div>
        </Labeled>
        <div className="checks">{flags.map(([name, label]) => <Checkbox key={name} checked={s[name]} onChange={(on) => set({ [name]: on, ...(name === 'fpv' && on && { orbit: false }) })}>{label}</Checkbox>)}</div>
      </div>
    </Dialog>
  )
}
