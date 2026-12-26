import './planner.css'
import { languageOf, languages } from '@tpn/i18n'
import { useEffect, useState, type ReactNode } from 'react'
import { Button, Card, Checkbox, NumberField, Segmented, Select, showError, type Option } from '../../../components/index.ts'
import { ask } from '../../../components/dialogs.tsx'
import { useT } from '../../../components/text.ts'
import { openFlyTab } from '../../../fly/open-tab.ts'
import { AircraftIcon, MapSettings } from '../../../fly/map/MapSettings.tsx'
import { UpdatesCard, useAppInfo } from '../../../help/UpdatesCard.tsx'
import { protect } from '../../../shell/password.tsx'
import { ShortcutGrid } from '../../../shell/ShortcutGrid.tsx'
import { inBrowser } from '../../../stores/browser.ts'
import { layoutNames, parseLayout, presets, useLayout, writeLayout, type LayoutName } from '../../../stores/display.ts'
import { useDebugMavlink } from '../../../stores/host-config.ts'
import { desktop, useSetting, writeSetting } from '../../../stores/index.ts'
import { FORM, forms } from '../../../stores/form.ts'
import { chooseTheme, chosenTheme, modeKey, openThemesFolder, themeKey, useThemes } from '../../../stores/themes.ts'
import { useAutoHide } from '../../../theme/panels.ts'
import { appWindows } from '../../../windows/registry.ts'
import { showWindow } from '../../../windows/WindowHost.tsx'
import { loadProfile, resetSettings, saveProfile } from './profiles.ts'
import { SpeechCard } from './SpeechCard.tsx'

function Line({ name, children }: { name: string; children: ReactNode }) {
  const t = useT()
  return <div className="line"><span className="k">{t(name)}</span>{children}</div>
}
function Tick({ setting, on = false, children }: { setting: string; on?: boolean; children: string }) {
  const [value, set] = useSetting(setting, on)
  return <Checkbox checked={value} onChange={set}>{children}</Checkbox>
}
function Choose({ name, setting, first, options }: { name: string; setting: string; first: string; options: readonly Option<string>[] }) {
  const [value, set] = useSetting(setting, first)
  return <Line name={name}><Select label={name} onCard width={170} value={options.some((o) => o.value === value) ? value : first} onChange={set} options={options} /></Line>
}
const lengths = [{ value: 'Meters', label: 'Meters' }, { value: 'Feet', label: 'Feet' }]
const speeds = [['meters_per_second', 'Meters per second'], ['fps', 'Feet per second'], ['kph', 'Kilometers per hour'], ['mph', 'Miles per hour'], ['knots', 'Knots']].map(([value, label]) => ({ value: value!, label: label! }))

/** TP ConfigPlanner.cs CMB_rate*: its lists, its defaults. */
const common = [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
export const rates = [
  { key: 'CMB_rateattitude', name: 'Attitude', hz: [...common, 50, 100], first: 4 },
  { key: 'CMB_rateposition', name: 'Position', hz: [...common, 20, 50, 100], first: 2 },
  { key: 'CMB_ratestatus', name: 'Mode and status', hz: [...common, 25, 35, 50], first: 2 },
  { key: 'CMB_raterc', name: 'RC', hz: [...common, 25, 35, 50], first: 2 },
  { key: 'CMB_ratesensors', name: 'Sensors', hz: [...common, 25, 50, 100], first: 2 },
] as const
export const ratePresets = { Fast: [4, 4, 4, 4, 4], Medium: [4, 2, 2, 2, 2], Slow: [2, 1, 1, 0, 1] } as const
const presetNames = ['Fast', 'Medium', 'Slow'] as const
const rateName = (hz: number) => (hz < 0 ? "Vehicle's own" : hz === 0 ? 'Off' : `${hz} Hz`)

function Rates() {
  const now = [useSetting(rates[0].key, 4)[0], useSetting(rates[1].key, 2)[0], useSetting(rates[2].key, 2)[0], useSetting(rates[3].key, 2)[0], useSetting(rates[4].key, 2)[0]]
  const preset = presetNames.find((p) => ratePresets[p].every((hz, i) => hz === now[i]))
  return (
    <Card>
      <span className="cap">Telemetry rates</span>
      <Segmented label="Telemetry rates" look="card" value={preset ?? ''} options={presetNames.map((p) => ({ value: p as string, label: p }))}
        onChange={(p) => rates.forEach((r, i) => writeSetting(r.key, ratePresets[p as keyof typeof ratePresets][i]!))} />
      {rates.map((r, i) => (
        <Line key={r.key} name={r.name}><Select label={`${r.name} rate`} onCard width={130} value={now[i]} onChange={(hz) => writeSetting(r.key, hz)}
          options={(r.hz as readonly number[]).map((hz) => ({ value: hz, label: rateName(hz) }))} placeholder={rateName(now[i]!)} /></Line>
      ))}
    </Card>
  )
}

function Profile() {
  const [list, setList] = useState<{ names: string[]; current: string }>({ names: [], current: '' })
  const read = () => void desktop.call('profiles.list', {}).then(setList, () => undefined)
  useEffect(read, [])
  return (
    <Card>
      <span className="cap">Profile</span>
      <Line name="Profile in use"><Select label="Profile in use" onCard width={170} value={list.current} placeholder="Default" onChange={(name) => void loadProfile(name).then(read)}
        options={[...(list.current && !list.names.includes(list.current) ? [list.current] : []), ...list.names].map((n) => ({ value: n, label: n || 'Default' }))} /></Line>
      <div className="fx g6"><Button onClick={() => void saveProfile(list.names, list.current).then((saved) => saved && read())}>Save</Button><span className="grow" />
        <Button variant="danger-text" onClick={() => void resetSettings(list.current)}>Reset</Button></div>
    </Card>
  )
}

function Language() {
  const [chosen, choose] = useSetting('language', '')
  return <Line name="Language"><Select label="Language" onCard width={170} value={languageOf(chosen || navigator.language)} onChange={choose} options={languages.map((l) => ({ value: l.code, label: l.name }))} /></Line>
}

function Appearance() {
  const [theme] = useSetting(themeKey, ''), [form, setForm] = useSetting<string>(FORM, 'Auto')
  const [mode, setMode] = useSetting(modeKey, 'dark')
  const { list: themes, refused } = useThemes()
  const [wide, setWide] = useSetting('HUD_SixteenXNine', true)
  const [free, setFree] = useSetting('HUD_Freeform', false)
  const { name, display } = useLayout()
  const choose = async (to: LayoutName) => {
    if (to !== 'Custom') return writeLayout({ name: to, display: presets[to] })
    const text = await desktop.call('layout.custom', {}).catch(() => null)
    const file = text === null ? undefined : parseLayout(text)
    writeLayout({ name: 'Custom', display: file?.display ?? display })
    if (!file) showWindow('layout')
  }
  return (
    <Card>
      <span className="cap">Appearance</span>
      <Language />
      <Line name="Interface"><Select label="Interface" onCard width={170} value={form} onChange={setForm} options={forms.map((f) => ({ value: f, label: f }))} /></Line>
      <Line name="Theme"><Button size="small" title="Open the themes folder" onClick={openThemesFolder}>Open Folder</Button><Select label="Theme" onCard width={170} value={chosenTheme(theme)} onChange={chooseTheme} options={themes.map((t) => ({ value: t.id, label: t.problem ? `${t.name} (error)` : t.name }))} /></Line>
      {refused && <span className="s12 yl" role="alert">{refused}</span>}
      <Line name="Light or dark"><Select label="Light or dark" onCard width={170} value={mode} onChange={setMode} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' }]} /></Line>
      <Line name="HUD"><Select label="HUD shape" onCard width={170} value={free ? 'free' : wide ? '16:9' : '4:3'} options={[{ value: '16:9', label: '16:9' }, { value: '4:3', label: '4:3' }, { value: 'free', label: 'Fill the space' }]}
        onChange={(v) => {
          if (v !== 'free') setWide(v === '16:9')
          setFree(v === 'free')
        }} /></Line>
      {display.displayPlannerLayout && <Line name="Layout">
        {name === 'Custom' && <Button size="small" onClick={() => showWindow('layout')}>Change</Button>}
        <Select label="Layout" onCard width={170} value={name} onChange={(n) => void choose(n)} options={layoutNames.map((n) => ({ value: n, label: n }))} /></Line>}
      <Line name="Aircraft icon"><AircraftIcon /></Line>
      <Tick setting="always_fullscreen" on>Always start full screen</Tick>
    </Card>
  )
}

function General() {
  const [autoHide, setAutoHide] = useAutoHide()
  const info = useAppInfo()
  const [folder, setFolder] = useSetting('logdirectory', '')
  const [protectedNow] = useSetting('password_protect', false)
  const debug = useDebugMavlink((s) => s.on)
  const browse = async () => {
    const path = await desktop.call('file.choosePath', { title: 'Log Folder', filters: [], directory: true }).catch((e: unknown) => showError('Log Folder', e))
    if (path) setFolder(path)
  }
  const shown = folder || info?.logDir || ''
  return (
    <Card>
      <span className="cap">General</span>
      {!inBrowser && <Line name="Log folder"><span className="el s12" style={{ maxWidth: 150, direction: 'rtl' }} data-tip={shown}>{`\u200E${shown}`}</span><Button size="small" onClick={() => void browse()}>Browse</Button></Line>}
      <Checkbox checked={autoHide} onChange={setAutoHide} tip="A press on the logo shows it. Choosing a theme sets it to the theme's.">Auto hide left panel when connected</Checkbox>
      <Tick setting="ask_mode_change">Ask before changing mode</Tick>
      <Checkbox checked={protectedNow} onChange={(on) => void protect(on)}>Password protect SETUP and SETTINGS</Checkbox>
      <Checkbox checked={debug} onChange={(on) => useDebugMavlink.setState({ on })} tip="Until the planner is closed">Write every MAVLink message to the Console</Checkbox>
      <div><Button size="small" onClick={() => showWindow('all-settings')}>All Settings</Button></div>
    </Card>
  )
}

/** TP GCSViews/ConfigurationView/ConfigPlanner.cs. A change is kept, and takes effect, at once. */
export default function Planner() {
  const { display } = useLayout()
  const [gcs, setGcs] = useSetting('gcsid', 255)
  const [track, setTrack] = useSetting('NUM_tracklength', 200)
  const joystick = appWindows.find((w) => w.id === 'joystick')
  return (
    <>
      <h1 className="h1">TitanPlanner</h1>
      <div className="planner">
        <div className="col">
          <Profile />
          <Card>
            <span className="cap">Units</span>
            <Choose name="Distance" setting="distunits" first="Meters" options={lengths} />
            <Choose name="Speed" setting="speedunits" first="meters_per_second" options={speeds} />
            <Choose name="Altitude" setting="altunits" first="Meters" options={lengths} />
            <span className="t3 s12">Software pages show raw values, not these units.</span>
          </Card>
          <Appearance />
        </div>
        <div className="col">
          <Rates />
          <Card>
            <span className="cap">Connection</span>
            <Tick setting="auto_connect_usb" on>Auto-connect over USB</Tick>
            <Tick setting="loadwpsonconnect" on>Load waypoints on connect</Tick>
            <Tick setting="Params_BG">Get this aircraft's parameters in the background</Tick>
            <Tick setting="param_background_others" on>Get the other aircraft's parameters in the background</Tick>
            {display.displayParamCommitButton && <Tick setting="autoParamCommit" on>Save parameters to storage after a write</Tick>}
            <Tick setting="CHK_resetapmonconnect">Reset on USB connect</Tick>
            <Line name="GCS ID"><NumberField aria-label="GCS ID" onCard width={130} min={1} max={4294967295} value={gcs} onChange={(v) => setGcs(Math.trunc(v))} /></Line>
          </Card>
          <Card>
            <span className="cap">Maps and joystick</span>
            <div className="fx g6 wrap">
              <Button onClick={() => void ask<void>((done) => <MapSettings onClose={() => done()} />)}>2D Map Settings</Button>
              <Button onClick={() => openFlyTab('tab3DMap')}>3D Map</Button>
              {joystick && <Button onClick={() => showWindow('joystick')}>Joystick Setup</Button>}
            </div>
            <Line name="Track length"><NumberField aria-label="Track length" onCard width={110} min={100} max={200000} step={100} value={track} onChange={setTrack} /></Line>
          </Card>
        </div>
        <div className="col"><SpeechCard /><General />{!inBrowser && <UpdatesCard />}</div>
      </div>
      <Card><span className="cap">Keyboard Shortcuts</span><ShortcutGrid columns={4} /></Card>
    </>
  )
}
