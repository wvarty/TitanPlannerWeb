import './gallery.css'
import { useState, type ReactNode } from 'react'
import {
  Button, Card, Checkbox, Chip, Combobox, ContextMenu, Dialog, Disc, Disclosure, Dot, EmptyState, Field, Icon, IconButton, KeyValue, Labeled, LinkButton, MenuButton, NumberField, Panel, Pill, ProgressBar,
  ProgressDialog, Radios, Row, Segmented, Select, SeverityTag, Slider, Splitter, Switch, Tabs, Tag, Tooltip, Tree, VirtualTable, confirm, iconNames, prompt, showError, toast, type Column, type MenuEntry,
} from '../components/index.ts'
import { Toast } from '../components/Toast.tsx'
import { useSetting } from '../stores/settings.ts'
import { modeKey } from '../stores/themes.ts'

const menu: MenuEntry[] = [
  { heading: 'Fly to' },
  { label: 'Fly To Here', icon: 'fly', shortcut: 'G', onSelect: () => said('Fly To Here') },
  { label: 'Point Camera Here', onSelect: () => said('Point Camera Here') },
  'divider',
  { label: 'Show Trail', checked: true, onSelect: () => said('Show Trail') },
  { label: 'Follow', checked: false, onSelect: () => said('Follow') },
  { label: 'Map type', items: [{ label: 'Satellite', checked: true, onSelect: () => said('Satellite') }, { label: 'Street', onSelect: () => said('Street') }, { label: 'More', items: [{ label: 'Terrain', onSelect: () => said('Terrain') }] }] },
  { label: 'Not now', disabled: true },
  'divider',
  { label: 'Clear Trail', tone: 'danger', onSelect: () => said('Clear Trail') },
]
const said = (title: string) => toast({ title, key: 'said' })

interface Line { name: string; value: number; units: string }
const lines: Line[] = Array.from({ length: 1284 }, (_, i) => ({ name: `PARAM_${i + 1}`, value: (i * 37) % 101, units: i % 3 ? 'm' : '' }))
const columns: Column<Line>[] = [
  { id: 'name', header: 'Name', width: 140, sort: (r) => r.name, render: (r) => r.name, resizable: true },
  { id: 'value', header: 'Value', width: 80, align: 'right', sort: (r) => r.value, render: (r) => <span className="n">{r.value}</span> },
  { id: 'units', header: 'Units', width: 80, grow: true, sort: (r) => r.units || undefined, render: (r) => r.units },
]
const Show = ({ title, children }: { title: string; children: ReactNode }) => <Panel title={title}><div className="col g8" style={{ padding: 12 }}>{children}</div></Panel>
const Line = ({ children }: { children: ReactNode }) => <div className="line">{children}</div>

/** `?view=gallery`: every component in every state, to check against the mocks. */
export default function Gallery() {
  const [on, setOn] = useState(true)
  const [text, setText] = useState('EK3_SRC1')
  const [number, setNumber] = useState(120)
  const [mode, setMode] = useState('b')
  const [baud, setBaud] = useState('115200')
  const [fence, setFence] = useState<number>(1)
  const [tab, setTab] = useState('quick')
  const [page, setPage] = useState('failsafe')
  const [row, setRow] = useState<string>()
  const [slide, setSlide] = useState(40)
  const [folded, setFolded] = useState(true)
  const [open, setOpen] = useState<'modal' | 'free' | 'progress'>()
  const [theme, setTheme] = useSetting(modeKey, 'dark')
  const choices = [{ value: 'a', label: 'Map' }, { value: 'b', label: 'Video' }, { value: 'c', label: 'Off', disabled: true }]
  const fences = [{ value: 0, label: 'Report only' }, { value: 1, label: 'RTL', hint: '1' }, { value: 2, label: 'Land' }, { value: 3, label: 'Brake', disabled: true }]
  return (
    <div className="gallery">
      <Show title="Button">
        <Line><Button>Button</Button><Button variant="primary">Primary</Button><Button variant="accent">Accent</Button><Button variant="danger">Danger</Button><Button variant="go">Go</Button><Button variant="danger-text">Danger text</Button><Button variant="ghost">Ghost</Button></Line>
        <Line><Button disabled>Disabled</Button><Button variant="primary" disabled>Primary</Button><Button busy>Busy</Button><Button icon="search">Icon</Button><Button count={3}>Write Params</Button></Line>
        <Line><Button size="small">Small</Button><Button size="small" variant="primary">Small</Button><Button size="large">Large</Button><LinkButton>Link</LinkButton></Line>
        <Line><IconButton icon="x" label="Close" /><IconButton icon="gear" label="Settings" filled /><IconButton icon="pin" label="Pin" pressed /><IconButton icon="more" label="More" disabled /></Line>
      </Show>
      <Show title="Field">
        <Line><Field aria-label="Name" value={text} onChange={setText} width={150} /><Field aria-label="Search" icon="search" placeholder="Search" value="" width={150} /><Field aria-label="Off" value="Disabled" disabled width={100} /></Line>
        <Line><Field aria-label="Clear" value={text} onChange={setText} clearable width={150} /><Field aria-label="Wrong" value="abc" error="Not an address" width={150} /><Field aria-label="Changed" value="1500" changed width={80} /></Line>
        <Line><Labeled label="Altitude"><NumberField value={number} onChange={setNumber} unit="m" min={0} max={500} width={110} /></Labeled><Labeled label="Throttle"><NumberField value={number} onChange={setNumber} unit="%" min={0} max={100} outOfRange="mark" steppers width={120} /></Labeled><NumberField aria-label="Small" small value={14550} start="Listen on" width={140} /></Line>
      </Show>
      <Show title="Select and Combobox">
        <Line><Select label="Fence action" value={fence} options={fences} onChange={setFence} width={150} /><Select label="None" value={undefined} placeholder="Choose" options={fences} width={120} /><Select label="Off" value={0} options={fences} disabled width={120} /></Line>
        <Line><Combobox label="Baud" value={baud} options={['57600', '115200', '921600'].map((b) => ({ value: b, label: b }))} allow={(t) => /^\d+$/.test(t)} onChange={setBaud} width={130} /></Line>
      </Show>
      <Show title="Checkbox, Switch, Segmented, Slider">
        <Line><Checkbox checked={on} onChange={setOn}>Checked</Checkbox><Checkbox checked={false}>Off</Checkbox><Checkbox checked={false} mixed>Some</Checkbox><Checkbox checked disabled>Disabled</Checkbox><Checkbox checked small>Small</Checkbox></Line>
        <Line><Switch label="On" checked={on} onChange={setOn} /><Switch label="Off" checked={!on} onChange={(v) => setOn(!v)} /><Switch label="Disabled" checked disabled /></Line>
        <Line><Segmented label="Bar" value={mode} options={choices} onChange={setMode} /><Segmented label="Panel" look="panel" value={mode} options={choices} onChange={setMode} /></Line>
        <Card><Segmented label="Card" look="card" value={mode} options={choices} onChange={setMode} /></Card>
        <Line><Segmented label="Accent" look="accent" value={mode} options={choices} onChange={setMode} /></Line>
        <Line><Radios label="Radios" value={mode} options={choices} onChange={setMode} /><Radios boxed label="Boxed radios" value={mode} options={choices.map((c) => ({ ...c, hint: 'a word about it' }))} onChange={setMode} /></Line>
        <Slider label="Volume" min={0} max={100} value={slide} onChange={setSlide} /><Slider label="Disabled slider" min={0} max={100} value={30} disabled />
      </Show>
      <Show title="Tabs">
        <Tabs label="Panel" value={tab} onChange={setTab} tabs={['quick', 'actions', 'messages', 'preflight', 'gauges', 'status', 'servo', 'scripts', 'tlogs', 'logs'].map((id) => ({ id, label: id[0]!.toUpperCase() + id.slice(1) }))} add={[{ label: 'Transponder', onSelect: () => said('Transponder') }]} />
        <span className="t2">{tab}</span>
      </Show>
      <Show title="Menu">
        <Line><MenuButton entries={menu} label="Menu">Menu<Icon name="down" size={14} /></MenuButton></Line>
        <ContextMenu entries={menu} label="Map" className="card"><span className="t2">Right-click here, or press Shift+F10 in it</span><Button size="small">In it</Button></ContextMenu>
      </Show>
      <Show title="Dialogs, toasts, tooltip">
        <Line>
          <Button onClick={() => setOpen('modal')}>Dialog</Button><Button onClick={() => setOpen('free')}>Not modal</Button><Button onClick={() => setOpen('progress')}>Progress</Button>
          <Button onClick={() => void confirm({ title: 'Arm Vehicle', text: "Please confirm you'd like to ARM the vehicle.", action: 'Arm', showAgain: 'gallery' }).then((yes) => said(yes ? 'Yes' : 'No'))}>Confirm</Button>
          <Button onClick={() => void confirm({ title: 'Clear the mission?', text: 'The vehicle forgets its mission.', action: 'Clear', danger: true }).then((yes) => said(yes ? 'Yes' : 'No'))}>Danger</Button>
          <Button onClick={() => void prompt({ title: 'Rename', label: 'Name', value: 'Home', check: (t) => (t.trim() ? undefined : 'Needs a name') }).then((t) => said(t ?? 'Canceled'))}>Prompt</Button>
          <Button onClick={() => void showError('Could not write', new Error('The vehicle did not answer.'))}>Error</Button>
        </Line>
        <Line><Button onClick={() => toast({ tone: 'success', title: 'Wrote 3 parameters', action: { label: 'Undo', run: () => said('Undone') } })}>Toast</Button><Tooltip text="Anything can have one"><span tabIndex={0}>Tooltip</span></Tooltip></Line>
        {(['info', 'success', 'caution', 'error'] as const).map((tone, id) => <Toast key={tone} toast={{ id: -1 - id, tone, title: tone, text: 'What happened, and what to do' }} />)}
        {open === 'modal' && (
          <Dialog title="Connection Options" subtitle="a subtitle" onClose={() => setOpen(undefined)} footer={<><Button variant="primary" onClick={() => setOpen(undefined)}>OK</Button><Button onClick={() => setOpen(undefined)}>Cancel</Button></>}>
            <Select label="Inside" value={fence} options={fences} onChange={setFence} />
            <Line><MenuButton entries={menu} label="Menu inside">Menu</MenuButton><Button onClick={() => void confirm({ title: 'On top?', text: 'A window over a window.', action: 'Yes' })}>Another</Button></Line>
          </Dialog>
        )}
        {open === 'free' && <Dialog title="Not modal" modal={false} width={300} onClose={() => setOpen(undefined)}>Move it by its title.</Dialog>}
        {open === 'progress' && <ProgressDialog title="Getting parameters" subtitle="from ArduCopter" percent={63} text="812 of 1,284" facts={[{ name: 'Elapsed', value: '4 s' }, { name: 'Retries', value: '0' }]} onCancel={() => setOpen(undefined)} />}
      </Show>
      <Show title="Pill, Chip, Tag">
        <Line><Chip>Chip</Chip><Chip disabled>Disabled</Chip><Pill>Pill</Pill><Disc icon="plus" label="Zoom in" /><Disc icon="cube" label="3D" pressed /><Dot /><Dot tone="good" /><Dot tone="caution" /><Dot tone="bad" /></Line>
        <Line><Tag>Plain</Tag>{(['good', 'caution', 'bad', 'accent', 'bright', 'nav'] as const).map((t) => <Tag key={t} tone={t}>{t}</Tag>)}</Line>
        <Line>{[0, 1, 2, 3, 4, 5, 6, 7].map((s) => <SeverityTag key={s} severity={s} />)}</Line>
      </Show>
      <Show title="Card, Row, Disclosure">
        <div className="fx g8"><Card title="Card" className="grow">Plain</Card><Card title="Card" active className="grow">Active</Card></div>
        <div><KeyValue name="Voltage">24.1 V</KeyValue><Row selected>Selected row</Row><Row>Row</Row></div>
        <Disclosure title="Advanced" defaultOpen>What is in it</Disclosure><Disclosure title="Closed">What is in it</Disclosure>
      </Show>
      <Panel title="Panel that folds" style={{ alignSelf: 'start' }} collapsed={folded} onCollapse={setFolded} actions={<IconButton icon="more" label="More" />}><div style={{ padding: 12 }}>What is in it</div></Panel>
      <Show title="Progress and empty">
        <ProgressBar label="a" value={30} /><ProgressBar label="b" value={60} tone="caution" /><ProgressBar label="c" value={90} tone="bad" large /><ProgressBar label="d" value={-1} />
        <EmptyState icon="plan" title="No mission" actions={<Button variant="primary">Read</Button>}>Read one from the vehicle, or draw one on the map.</EmptyState>
      </Show>
      <Show title="Tree">
        <div className="fx" style={{ alignItems: 'start' }}>
          <Tree className="pn grow" label="Setup" selected={page} onSelect={setPage} nodes={[
            { id: 'firmware', label: 'Install Firmware' },
            { id: 'mandatory', label: 'Hardware', children: [{ id: 'frame', label: 'Frame Type' }, { id: 'accel', label: 'Accel Calibration', disabled: true }, { id: 'failsafe', label: 'FailSafe' }] },
            { id: 'optional', label: 'Optional', children: [{ id: 'rtk', label: 'RTK/GPS Inject' }] },
          ]} />
          <Tree flat className="pn grow" label="Config" selected={page} onSelect={setPage} nodes={[{ id: 'fence', label: 'GeoFence' }, { id: 'failsafe', label: 'Basic Tuning' }, { id: 'full', label: 'Parameters', end: 1284 }]} />
        </div>
      </Show>
      <Show title="VirtualTable"><div className="pn" style={{ height: 260 }}><VirtualTable label="Parameters" rows={lines} columns={columns} rowKey={(r) => r.name} selected={row} onSelect={(r) => setRow(r.name)} onActivate={(r) => said(r.name)} /></div></Show>
      <Show title="Splitter"><div className="stage"><Splitter id="gallery" direction="across" initial={140} label="Width"><div className="pn grow">One</div><Splitter id="gallery2" direction="down" initial={80} sized="second" min={40} minOther={40} label="Height"><div className="pn grow">Two</div><div className="pn grow">Three</div></Splitter></Splitter></div></Show>
      <Show title="Icon"><Line>{iconNames.map((n) => <span key={n} data-tip={n}><Icon name={n} size={20} /></span>)}</Line></Show>
      <Show title="Theme"><Segmented label="Theme" value={theme} onChange={setTheme} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' }]} /></Show>
    </div>
  )
}
