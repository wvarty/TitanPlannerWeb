import { TfrStatus } from '../../map/airspace/Airspace.tsx'
import { useRef } from 'react'
import { showWindow } from '../../windows/WindowHost.tsx'
import { Button, Checkbox, Dialog, NumberField, prompt, Select, showError } from '../../components/index.ts'
import { lineColors } from '../../map/index.ts'
import { ProviderPicker, RestrictedNote } from '../../map/ProviderPicker.tsx'
import { desktop, readSetting, useSetting, useSettingsFrom, writeSetting } from '../../stores/index.ts'
import { COORD_SYSTEMS, coordSystem } from './coords.ts'

/**
 * Each line with the setting that draws it. TP's window has Direction to WP and Target Heading the other way round: there,
 * unticking one hides the other's line (GMapMarkerPlane.cs draws DisplayNavBearing green and DisplayTarget orange).
 */
const lines = [
  ['Current Heading', 'GMapMarkerBase_DisplayHeading', lineColors.heading], ['Direction to WP', 'GMapMarkerBase_DisplayTarget', lineColors.target],
  ['Target Heading', 'GMapMarkerBase_DisplayNavBearing', lineColors.bearing], ['Ground Track', 'GMapMarkerBase_DisplayCOG', lineColors.course],
  ['Turn Radius', 'GMapMarkerBase_DisplayRadius', lineColors.radius],
] as const
const tooltipDefault = '{alt}{altunit} {airspeed}{speedunit} id:{sysid} Sats:{satcount} HDOP:{gpshdop} Volts:{battery_voltage}'
const keys = [
  ...lines.map(([, key]) => key), 'GMapMarkerBase_length', 'GMapMarkerBase_InactiveStyle', 'custom_aircraft_icon', 'custom_aircraft_icon_image', 'mapicondesc', 'DoubleClickFlyToHere', 'Map2D_ClickWaypointGoThere',
  'Map2D_ShowWind', 'Map2D_ShowMissionProgress', 'Map2D_ShowPosition', 'Map2D_CoordinateSystem', 'NUM_tracklength', 'CHK_disttohomeflightdata', 'mapCache',
  'CHK_maprotation', 'showairports', 'ShowNoFly', 'showtfr', 'enableadsb',
]

/** TP Map2DSettingsDialog.cs. A change shows at once, where TP applies them as the window closes; Reset puts back the defaults. */
export function MapSettings({ onClose }: { onClose(): void }) {
  const [length, setLength] = useSetting('GMapMarkerBase_length', 500)
  const [others, setOthers] = useSetting('GMapMarkerBase_InactiveStyle', 'Transparent')
  const [tip, setTip] = useSetting('mapicondesc', '')
  const [system, setSystem] = useSetting('Map2D_CoordinateSystem', 'GEO')
  const [track, setTrack] = useSetting('NUM_tracklength', 200)
  const [access, setAccess] = useSetting('mapCache', 'ServerAndCache')
  const [rotate, setRotate] = useSetting('CHK_maprotation', false)
  const [noFly, setNoFly] = useSetting('ShowNoFly', true)
  const [traffic, setTraffic] = useSetting('enableadsb', false)
  const saved = useSettingsFrom('mapicondesc_default')['mapicondesc_default'] ?? tooltipDefault
  const tooltip = async (on: boolean) => {
    if (!on) return setTip('')
    const text = await prompt({ title: 'Tooltip', label: 'What do you want it to show?', value: saved, action: 'Show' })
    if (!text) return
    setTip(text)
    writeSetting('mapicondesc_default', text)
  }
  return (
    <Dialog title="2D Map Settings" width={640} onClose={onClose}
      footer={<><Button variant="primary" onClick={onClose}>Close</Button><Button onClick={() => { for (const k of keys) writeSetting(k, null) }}>Reset</Button></>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, alignItems: 'start' }}>
        <div className="col g16">
          <Group title="Legend">
            {lines.map(([label, key, color]) => (
              <div key={key} className="fx g8">
                <svg width="30" height="16" aria-hidden><rect width="30" height="16" rx="4" fill="#EBECEE" /><path d="M6 8H24" stroke={color} strokeWidth="3" strokeLinecap="round" /></svg>
                <Toggle label={label} setting={key} />
              </div>
            ))}
            <Line label="Line Length"><NumberField value={length} onChange={setLength} min={0} max={2000} step={10} width={110} unit="px" aria-label="Line Length" /></Line>
          </Group>
          <Group title="Vehicle">
            <Line label="Other Vehicles"><Select label="Other Vehicles" value={others} onChange={setOthers} width={150} options={['Normal', 'Transparent', 'Hidden'].map((v) => ({ value: v, label: v }))} /></Line>
            <Line label="Icon"><AircraftIcon /></Line>
            <Checkbox checked={tip !== ''} onChange={(on) => void tooltip(on)}>Show a tooltip on the vehicle</Checkbox>
          </Group>
        </div>
        <div className="col g16">
          <Group title="Map">
            <Line label="Type"><ProviderPicker note={false} /></Line>
            <RestrictedNote />
            <Checkbox checked={rotate} onChange={(on) => {
              setRotate(on)
              if (on) setNoFly(false)
            }}>Rotate the map to follow the vehicle</Checkbox>
            <Toggle label="Show the distance to home" setting="CHK_disttohomeflightdata" off />
            <Line label="Track Length"><NumberField value={track} onChange={setTrack} min={100} max={200000} step={100} width={110} aria-label="Track Length" /></Line>
            <Line label="Map Access"><Select label="Map Access" value={access} onChange={setAccess} width={150} options={['ServerAndCache', 'ServerOnly', 'CacheOnly'].map((v) => ({ value: v, label: v }))} /></Line>
            <Line label=""><Button size="small" onClick={() => void openCache()}>Open Map Cache Folder</Button></Line>
            <Line label=""><Button size="small" onClick={() => { onClose(); showWindow('propagation') }}>Propagation Settings</Button></Line>
          </Group>
          <Group title="Overlays">
            <Toggle label="Airports" setting="showairports" />
            <Checkbox checked={noFly} onChange={(on) => {
              setNoFly(on)
              if (on) setRotate(false)
            }}>No-fly zones</Checkbox>
            <Checkbox checked={traffic} onChange={(on) => void (on ? askTraffic() : Promise.resolve(true)).then((yes) => yes && setTraffic(on))}>ADS-B traffic</Checkbox>
            <Toggle label="TFRs (US temporary flight restrictions)" setting="showtfr" />
            <TfrStatus />
            <p className="s12 t3">The map can’t rotate while no-fly zones are shown.</p>
          </Group>
          <Group title="On the Map">
            <Toggle label="Double-click to go there" setting="DoubleClickFlyToHere" />
            <Toggle label="Click on a waypoint to go there" setting="Map2D_ClickWaypointGoThere" />
            <p className="s12 t3">Makes it the current waypoint and switches to Auto, after asking.</p>
            <Toggle label="Wind compass" setting="Map2D_ShowWind" />
            <Toggle label="Mission progress" setting="Map2D_ShowMissionProgress" />
            <Toggle label="Position" setting="Map2D_ShowPosition" />
            <Line label="Coordinates"><Select label="Coordinates" value={coordSystem(system)} onChange={setSystem} width={110} options={COORD_SYSTEMS.map((v) => ({ value: v, label: v }))} /></Line>
          </Group>
        </div>
      </div>
    </Dialog>
  )
}
/** TP's Choose Image: shown in place of every vehicle's shape. The image is kept in the settings, so that it stays when its file goes. */
export function AircraftIcon() {
  const [name, setName] = useSetting('custom_aircraft_icon', '')
  const [, setImage] = useSetting('custom_aircraft_icon_image', '')
  const input = useRef<HTMLInputElement>(null)
  const choose = async (file: File) => {
    try {
      const bitmap = await createImageBitmap(file)
      const scale = Math.min(1, 140 / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      setImage(canvas.toDataURL('image/png'))
      setName(file.name)
    } catch {
      await showError('Select Custom Aircraft Icon', "That file isn't an image the planner can read.")
    }
  }
  return (
    <>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/bmp" hidden aria-label="Aircraft icon file" onChange={(e) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) void choose(file)
      }} />
      <Button size="small" onClick={() => input.current?.click()}><span className="el" style={{ maxWidth: 110 }}>{name.split(/[\\/]/).pop() || 'Choose Image…'}</span></Button>
      <Button size="small" disabled={!name} onClick={() => {
        setName(null)
        setImage(null)
      }}>Default</Button>
    </>
  )
}
async function openCache(): Promise<void> {
  try {
    const { dataDir } = await desktop.call('app.info', {})
    await desktop.call('shell.showItem', { path: `${dataDir}/tiles` })
  } catch (e) {
    await showError('The map cache folder couldn’t be opened', e)
  }
}
/** TP AskAdsbServer: the server, and a TCP one's port. False if canceled. */
async function askTraffic(): Promise<boolean> {
  const answer = await prompt({ title: 'ADSB Server', label: 'Server IP or API base URL (see ardupilot.org/planner/docs/common-adsb.html). Live data from adsb.fi is for personal, non-commercial use.', value: readSetting('adsbserverv2', readSetting('adsbserver', '')) || 'https://opendata.adsb.fi', action: 'OK' })
  if (!answer) return false
  const server = answer.trim().replace(/\/$/, '')
  if (!/^http/i.test(server)) {
    const port = await prompt({ title: 'Server port', label: 'Server port?', value: readSetting('adsbport', '30003'), action: 'OK' })
    if (!port) return false
    writeSetting('adsbport', port.trim())
  }
  writeSetting('adsbserverv2', server)
  return true
}
function Toggle({ label, setting, off = false }: { label: string; setting: string; off?: boolean }) {
  const [on, set] = useSetting(setting, !off)
  return <Checkbox checked={on} onChange={set}>{label}</Checkbox>
}
const Group = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="col g8"><h3 className="h3">{title}</h3>{children}</section>
const Line = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="fx g10"><span className="grow">{label}</span>{children}</div>
