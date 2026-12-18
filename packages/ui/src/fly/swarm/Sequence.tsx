import './swarm.css'
import { useState } from 'react'
import { create } from 'zustand'
import { dronesOf, placesOf, readSequence, withDrones, writeSequence, type Layout, type Sequence } from '@tpn/core/swarm/sequence.ts'
import { Button, Checkbox, confirm, IconButton, Labeled, NumberField, prompt, Select, showError, showMessage } from '../../components/index.ts'
import { desktop, link, readField } from '../../stores/index.ts'
import { arm, each, mode, nameWithId, takeoff } from './commands.ts'
import { Grid, type GridImage } from './Grid.tsx'
import { useSwarmList } from './parts.tsx'

interface State { sequence: Sequence; current: number; step: number; start: { lat: number; lng: number } | undefined; image: GridImage | undefined; ran: string }
const useSequence = create<State>(() => ({ sequence: { layouts: [], steps: [] }, current: 0, step: 0, start: undefined, image: undefined, ran: '' }))
const FILTERS = [{ name: 'Sequence', extensions: ['txt', 'json'] }, { name: 'All files', extensions: ['*'] }]
/** TP ButtonList "Move Image" */
const moves: [string, (i: GridImage, by: number) => GridImage][] = [
  ['Up', (i, by) => ({ ...i, y: i.y + by })], ['Down', (i, by) => ({ ...i, y: i.y - by })], ['Left', (i, by) => ({ ...i, x: i.x - by })], ['Right', (i, by) => ({ ...i, x: i.x + by })],
  ['X+', (i, by) => ({ ...i, width: i.width + by })], ['X-', (i, by) => ({ ...i, width: Math.max(0.1, i.width - by) })], ['Y+', (i, by) => ({ ...i, height: i.height + by })], ['Y-', (i, by) => ({ ...i, height: Math.max(0.1, i.height - by) })],
]

/** Layouts of a swarm of copters, flown one after the other. TP Swarm/Sequence/LayoutEditor.cs. */
export default function SequenceEditor() {
  const { sequence, current, step, start, image, ran } = useSequence()
  const list = useSwarmList().filter((v) => v.firmware !== 'ArduPlane')
  const [vertical, setVertical] = useState(false)
  const [by, setBy] = useState(1)
  const [busy, setBusy] = useState(false)
  const set = (s: Partial<State>) => useSequence.setState(s)
  const layout = sequence.layouts[current]
  const ids = dronesOf(sequence)
  const change = (f: (l: Layout) => Layout) => set({ sequence: { ...sequence, layouts: sequence.layouts.map((l, i) => (i === current ? f(l) : l)) } })
  const attempt = (title: string, work: () => Promise<void>) => void work().catch((e: unknown) => showError(title, e))

  const load = () => attempt('Load', async () => {
    const file = await desktop.call('file.open', { title: 'Load', filters: FILTERS })
    if (file) set({ sequence: readSequence(file.text), current: 0, step: 0, start: undefined, ran: '' })
  })
  const save = () => attempt('Save', async () => void (await desktop.call('file.save', { title: 'Save', name: 'sequence.txt', filters: FILTERS, text: writeSequence(sequence) })))
  const create = async () => {
    const id = (await prompt({ title: 'New Layout', label: 'Layout Name', value: `Layout ${sequence.layouts.length + 1}`, action: 'Add', check: (t) => (t.trim() === '' ? 'It needs a name.' : sequence.layouts.some((l) => l.id === t.trim()) ? 'There is a layout of that name already.' : undefined) }))?.trim()
    if (!id) return
    const offsets = layout?.offsets ?? Object.fromEntries((list.length ? list.map((v) => v.sysid) : [1]).map((n, i) => [n, { x: i * 5, y: 0, z: 5 }]))
    set({ sequence: { ...sequence, layouts: [...sequence.layouts, { id, delayStart: 0, delayEnd: 0, offsets }] }, current: sequence.layouts.length })
  }
  const setImage = () => attempt('Set image', async () => {
    const file = await desktop.call('file.openFiles', { title: 'Set image', filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'bmp', 'gif'] }], multiple: false })
    const data = file?.files[0]?.data
    if (image) URL.revokeObjectURL(image.url)
    // TP: canceling takes the image away
    set({ image: data ? { url: URL.createObjectURL(new Blob([new Uint8Array(data)])), x: -20, y: 20, width: 40, height: 40 } : undefined })
  })
  const drones = list.filter((v) => ids.includes(v.sysid))
  const doTakeoff = async () => {
    if (!(await confirm({ title: 'Takeoff', text: `Put ${drones.map(nameWithId).join(', ')} in Guided, arm them and take off to 2 m?`, action: 'Takeoff', danger: true }))) return
    setBusy(true)
    const first = drones[0]
    if (first) set({ start: { lat: readField('lat', first.key) ?? 0, lng: readField('lng', first.key) ?? 0 } })
    const up = await each(drones, 'Takeoff', [mode('GUIDED'), arm(true), takeoff(2)]).finally(() => setBusy(false))
    if (up.length < drones.length) await showMessage('Takeoff', `${up.length} of ${drones.length} take off. ${drones.filter((d) => !up.includes(d.key)).map(nameWithId).join(', ')} did not.`)
  }
  const runStep = () => attempt('Run Step', async () => {
    const id = sequence.steps[step]
    const next = sequence.layouts.find((l) => l.id === id)
    if (!next) throw new Error(id === undefined ? 'There are no more steps.' : `There is no layout ${id}.`)
    const first = drones[0]
    if (!first) throw new Error('None of the drones of this sequence is connected.')
    const from = start ?? { lat: readField('lat', first.key) ?? 0, lng: readField('lng', first.key) ?? 0 }
    if (from.lat === 0 && from.lng === 0) throw new Error(`${nameWithId(first)} has no position yet.`)
    const to = placesOf(next, from).flatMap((p) => drones.filter((v) => v.sysid === p.sysid).map((v) => ({ vehicle: v.key, ...p.to })))
    await link.call('swarm.goTo', { to })
    set({ start: from, step: step + 1, ran: `${id}: ${step + 1} of ${sequence.steps.length}, sent to ${to.length}` })
  })
  const moveStep = (i: number, d: number) => {
    const steps = [...sequence.steps]
    const [s] = steps.splice(i, 1)
    steps.splice(i + d, 0, s!)
    set({ sequence: { ...sequence, steps } })
  }
  return (
    <div className="col g12">
      <div className="fx g8" style={{ flexWrap: 'wrap' }}>
        <Button icon="folder" onClick={load}>Load</Button><Button disabled={!sequence.layouts.length} onClick={save}>Save</Button>
        <Select label="Layout" width={170} value={current} placeholder="No layout" options={sequence.layouts.map((l, value) => ({ value, label: l.id }))} onChange={(i) => set({ current: i })} />
        <Button onClick={() => void create()}>New Layout</Button>
        <Labeled label="Number of drones"><NumberField aria-label="Number of drones" width={90} min={1} max={1000} step={1} decimals={0} value={Math.max(1, ids.length)} disabled={!layout} onChange={(n) => set({ sequence: withDrones(sequence, n) })} /></Labeled>
        <Button disabled={!layout} onClick={() => set({ sequence: { ...sequence, steps: [...sequence.steps, layout!.id] } })}>Add Step</Button>
        <Button onClick={setImage}>Set image</Button>
      </div>
      <div className="swarm-window">
        <div className="col g8" style={{ flex: 1, minWidth: 0 }}>
          <Grid label="Layout" vertical={vertical} image={image} points={Object.entries(layout?.offsets ?? {}).map(([key, at]) => ({ key, label: key, at }))} onMove={(key, at) => change((l) => ({ ...l, offsets: { ...l.offsets, [key]: at } }))} />
          <div className="fx g12" style={{ flexWrap: 'wrap' }}>
            <Checkbox checked={vertical} onChange={setVertical}>Vertical</Checkbox>
            {image && <><span className="s12 t2">Move image</span>{moves.map(([name, f]) => <Button key={name} size="small" onClick={() => set({ image: f(image, by) })}>{name}</Button>)}<Select small label="Scale" width={100} value={by} options={[0.1, 1, 10].map((value) => ({ value, label: `Scale ${value}` }))} onChange={setBy} /></>}
          </div>
        </div>
        <div className="swarm-side" style={{ width: 300 }}>
          {layout && Object.entries(layout.offsets).length <= 12 && (
            <div className="swarm-people">{Object.entries(layout.offsets).map(([id, o]) => (
              <div key={id} className="fx g8 s12"><span className="b" style={{ width: 24 }}>{id}</span>{(['x', 'y', 'z'] as const).map((axis) => <NumberField key={axis} small aria-label={`Drone ${id} ${axis}`} start={axis} width={84} decimals={1} step={1} min={-5000} max={5000} value={o[axis]} onChange={(n) => change((l) => ({ ...l, offsets: { ...l.offsets, [id]: { ...o, [axis]: n } } }))} />)}</div>
            ))}</div>
          )}
          <ol className="swarm-people" aria-label="Steps" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {sequence.steps.length === 0 && <li className="s12 t3">No steps yet. Add Step adds the layout shown.</li>}
            {sequence.steps.map((id, i) => (
              <li key={i} className="swarm-person s12" aria-current={i === step ? 'step' : undefined}>
                <button type="button" style={{ all: 'unset', cursor: 'pointer', flex: 1 }} className={i === step ? 'b cy' : ''} onClick={() => set({ current: Math.max(0, sequence.layouts.findIndex((l) => l.id === id)) })}>{i + 1}. {id}</button>
                <IconButton icon="up" label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => moveStep(i, -1)} /><IconButton icon="down" label={`Move step ${i + 1} down`} disabled={i === sequence.steps.length - 1} onClick={() => moveStep(i, 1)} />
                <IconButton icon="trash" label={`Remove step ${i + 1}`} onClick={() => set({ sequence: { ...sequence, steps: sequence.steps.filter((_, k) => k !== i) }, step: Math.min(step, sequence.steps.length - 1) })} />
              </li>
            ))}
          </ol>
          <div className="fx g8" style={{ flexWrap: 'wrap' }}>
            <Button disabled={busy || !drones.length} busy={busy} onClick={() => void doTakeoff()}>Takeoff</Button>
            <Button variant="primary" disabled={!drones.length || step >= sequence.steps.length} onClick={runStep}>Run Step</Button>
            <Button onClick={() => set({ step: 0, start: undefined, ran: '' })}>Reset</Button>
          </div>
          <p role="status" className="s12 t2">{ran || `${drones.length} of ${ids.length} drones are connected. Heights are above each one's home.`}</p>
        </div>
      </div>
    </div>
  )
}
