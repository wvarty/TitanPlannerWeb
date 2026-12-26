import './livedata.css'
import { useEffect, useMemo, useState } from 'react'
import { formatG } from '@tgcs/core/mission/dotnet.ts'
import { formatLive, isPlottable, MAX_LIVE, parseLive, plotUnits } from '@tgcs/core/plots/multi-plot.ts'
import { fieldInfo, stringCompareTo } from '@tgcs/core/state/field-info.ts'
import { Button, Checkbox, Dialog, EmptyState, Field, showMessage } from '../../components/index.ts'
import { followStatus, LiveGraph, plotColor, PlotLegend, recorder, saveCsv, ToolButtons, useGraphTools, type LiveSource } from '../../plots/index.ts'
import { useAllFields, useSetting, useUnits } from '../../stores/index.ts'
import { useCustomNames } from '../../windows/checklist/cells.tsx'
import { showWindow } from '../../windows/WindowHost.tsx'
import { valueText } from '../status/values.ts'

// the tuning graph's key
const KEY = 'Tuning_Graph_Selected'
const FIRST = 'roll|pitch|nav_roll|nav_pitch|'
// once it was looked at it goes on while another tab is open, as TP's does
let following: { text: string; stop: () => void } | undefined
function follow(names: readonly string[]): void {
  const text = names.join()
  if (following?.text === text) return
  // the new ones first, so that those of both keep their readings
  const stop = followStatus(names)
  following?.stop()
  following = { text, stop }
}

/** The Live Data tab: a graph of the Status values chosen. TP FlightData.cs AddLiveData. */
export default function LiveData() {
  const [saved, save] = useSetting(KEY, FIRST)
  const heard = useCustomNames(), units = useUnits()
  const tools = useGraphTools()
  const [choosing, setChoosing] = useState(false)
  const { names, custom } = useMemo(() => {
    const p = parseLive(saved)
    return { names: p.names, custom: new Map([...p.custom, ...heard]) }
  }, [saved, heard])
  useEffect(() => follow(names), [names])
  const source = useMemo((): LiveSource => {
    const all = new Set(names.map((n) => plotUnits(n, units, custom)))
    return {
      id: `live ${names.join()} ${JSON.stringify(units)}`, file: names.length === 1 ? `Status.${names[0]}` : 'Status', names: names.map((n) => custom.get(n) ?? n),
      units: all.size === 1 ? [...all][0]! : '', samples: (points) => (names.length ? recorder.last(names, points) : []),
    }
  }, [names, custom, units])
  const toggle = (name: string, on: boolean) => {
    if (on && names.length >= MAX_LIVE) return void showMessage('Live Data', `Max ${MAX_LIVE} at a time.`)
    save(formatLive(on ? [...names, name] : names.filter((n) => n !== name), custom))
  }
  return (
    <div className="livedata col grow g8">
      <div className="fx g6 wrap">
        <Button size="small" tip="Choose the values to graph" onClick={() => setChoosing(true)}>Choose Values…</Button>
        <ToolButtons tools={tools} />
        <Button size="small" onClick={() => void saveCsv(source, tools.points)}>Save Data As CSV</Button>
        <span className="grow" />
        <Button size="small" tip="A window of graphs of Status values and MAVLink fields" onClick={() => showWindow('multiplot')}>Multi Plot</Button>
      </div>
      {names.length === 0 ? <EmptyState icon="chart" title="No values chosen" actions={<Button onClick={() => setChoosing(true)}>Choose Values…</Button>} /> : (
        <LiveGraph source={source} tools={tools} label="Live Data">
          {(graph, plot) => <>
            {plot}
            <PlotLegend items={source.names.map((label, i) => {
              const of = (n: string) => graph.lines[i]?.stats.find((s) => s.name === n)?.value ?? '–'
              return { label, color: plotColor(i), text: `${of('Lowest')} / ${of('Highest')} / ${of('Mean')}` }
            })}>
              <span className="t3 s11 far">low / high / mean</span>
            </PlotLegend>
          </>}
        </LiveGraph>
      )}
      {choosing && <Chooser chosen={names} custom={custom} onToggle={toggle} onClose={() => setChoosing(false)} />}
    </div>
  )
}

/** Every number of the state under TP's groups, with its value now. TP Controls/DisplayThisForm.cs. */
function Chooser({ chosen, custom, onToggle, onClose }: { chosen: readonly string[]; custom: ReadonlyMap<string, string>; onToggle(name: string, on: boolean): void; onClose(): void }) {
  const [search, setSearch] = useState('')
  const fields = useAllFields(), units = useUnits()
  const groups = useMemo(() => {
    const t = search.trim().toLowerCase(), found = new Map<string, { name: string; label: string }[]>()
    for (const name of Object.keys(fieldInfo).filter(isPlottable)) {
      if (name.startsWith('customfield') && !custom.has(name)) continue
      const group = fieldInfo[name]!.group || 'Other', label = custom.get(name) ?? name
      if (![label, name, group, fieldInfo[name]!.text].some((s) => s.toLowerCase().includes(t))) continue
      found.set(group, [...(found.get(group) ?? []), { name, label }])
    }
    return [...found].sort(([a], [b]) => stringCompareTo(a, b)).map(([group, list]) => ({ group, list: list.sort((a, b) => stringCompareTo(a.label, b.label)) }))
  }, [search, custom])
  return (
    <Dialog title="Choose Values" subtitle={`${chosen.length} of at most ${MAX_LIVE}`} width="min(980px, 90vw)" onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <Field icon="search" placeholder="Search" aria-label="Search the values" value={search} onChange={setSearch} clearable onCard />
      <div className="choose scroll" tabIndex={0} role="group" aria-label="Values">
        {groups.length === 0 && <p className="t2">Nothing has this name.</p>}
        {groups.map(({ group, list }) => (
          <section key={group} aria-label={group}>
            <h3 className="cap">{group}</h3>
            {list.map(({ name, label }) => (
              <div className="fx g6" key={name}>
                <Checkbox small checked={chosen.includes(name)} onChange={(on) => onToggle(name, on)} tip={fieldInfo[name]!.text}>{label}</Checkbox>
                <span className="grow" /><span className="n s11 t3 nw">{short(valueText(name, fields[name], units))}</span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Dialog>
  )
}
const short = (t: string) => (t.length > 9 && Number.isFinite(Number(t)) ? formatG(Number(t), 7) : t)
