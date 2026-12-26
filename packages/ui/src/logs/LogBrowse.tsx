/** The log browser: any field of a log on a graph, with the modes and events, the map, the messages and the parameters. TP Log/LogBrowse.cs. */
import './logs.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createStore } from 'zustand'
import type { OpenLogInfo } from '@tgcs/core/api/services-logs.ts'
import { instanceNote, type LogEvent, type LogParam } from '@tgcs/core/logs/query.ts'
import { parseModifier } from '@tgcs/core/logs/series.ts'
import { Button, Checkbox, EmptyState, Field, IconButton, MenuButton, ProgressBar, prompt, Segmented, Select, showError, showMessage, Splitter, toast, useContextMenu, VirtualTable, type Column, type MenuEntry } from '../components/index.ts'
import { modeColor } from '../fly/summary/facts.ts'
import { joinColumns, PlotLegend, plotColor, plotDash, TimePlot, type PlotSeries, type Range } from '../plots/index.ts'
import { useShortcut } from '../shell/shortcuts.ts'
import { desktop, services, useSetting, writeSetting } from '../stores/index.ts'
import { LogMap, type Cursor } from './LogMap.tsx'
import { LogTable, type TableHandle } from './LogTable.tsx'
import { LogTree } from './LogTree.tsx'
import { addLine, keptLines, lineId, lineLabel, overlays, paramText, restoreLines, rowTime, sinceText, type Line, type TreeLine } from './model.ts'
import { browseLog, chooseLog, fileName } from './open.tsx'
import { convertTo } from './run.ts'
import { useDocs, useEvents, useLogParams, useModes, useOpenLog, usePlaces, usePresets, useSeries } from './use-log.ts'

/** where the window of its own finds which log it was popped out with */
const POPPED = 'LogBrowse_popped'
const g4 = (v: number) => String(Number(v.toPrecision(5)))

export default function LogBrowse({ path: given }: { path?: string }) {
  const [path, setPath] = useState(given)
  const opening = useOpenLog(path)
  const load = async () => {
    const p = await chooseLog('Load A Log')
    if (p) setPath(p)
  }
  if (opening.state === 'open') return <Browser key={opening.info.id} info={opening.info} onLoad={() => void load()} />
  return (
    <div className="lb none">
      {opening.state === 'opening' ? (
        <div className="col g10 wait"><span className="b">{opening.text}</span><ProgressBar value={opening.percent} label="Opening the log" /><Button onClick={() => setPath(undefined)}>Cancel</Button></div>
      ) : (
        <EmptyState icon={opening.state === 'failed' ? 'warn' : 'folder'} title={opening.state === 'failed' ? 'The log could not be read' : 'No log is open'} actions={<Button variant="primary" onClick={() => void load()}>Load A Log</Button>}>
          {opening.state === 'failed' ? `${fileName(path ?? '')}: ${opening.error}` : 'A dataflash log (.bin, .log), a telemetry log (.tlog) or a ULog (.ulg).'}
        </EmptyState>
      )}
    </div>
  )
}
/** As the whole of a window of its own. */
export function LogBrowsePopOut() {
  const [popped] = useSetting(POPPED, '')
  const first = useRef(popped)
  useEffect(() => writeSetting(POPPED, null), [])
  return <LogBrowse {...(first.current ? { path: first.current } : {})} />
}

function Browser({ info, onLoad }: { info: OpenLogInfo; onLoad(): void }) {
  const { id } = info
  const kind = info.kind === 'tlog' ? 'LB_GraphTlog' : 'LB_Graph'
  const [kept, keep] = useSetting(kind, '')
  const [saved, saveGraphs] = useSetting('LB_Graphs', '')
  const [lines, setLinesOnly] = useState<readonly Line[]>(() => restoreLines(kept, info))
  const setLines = (next: readonly Line[]) => {
    setLinesOnly(next)
    keep(keptLines(next))
  }
  const restored = useRef(new Set(lines.map(lineId)))
  const [view, setView] = useState<Range>()
  const [preset, setPreset] = useState('')
  const [expression, setExpression] = useState('')
  const [table, setTable] = useSetting('LB_Grid', false)
  const [below, setBelow] = useState<'table' | 'messages' | 'params'>('table')
  const [types, setTypes] = useState('')
  const [map, setMap] = useSetting('LB_Map', false)
  const [clock, setClock] = useSetting('LB_Time', true)
  const [modesOn, setModes] = useSetting('LB_Mode', true)
  const [errors, setErrors] = useSetting('LB_Error', true)
  const [eventsOn, setEvents] = useSetting('LB_Event', true)
  const [messages, setMessages] = useSetting('LB_MSG', true)
  const [cursor] = useState(() => createStore<Cursor>(() => ({})))
  const [picked, setPicked] = useState<number>()
  const box = useRef<HTMLDivElement>(null)
  const grid = useRef<TableHandle>(null)
  const [toLine, setToLine] = useState<number>()
  const modes = useModes(id), events = useEvents(id), params = useLogParams(id), presets = usePresets(id), docs = useDocs(id), places = usePlaces(id, map)

  // the axis is in seconds, since 1970 when the log has a clock
  const base = clock && info.bootTime !== null ? info.bootTime / 1000 : 0
  const toX = useCallback((ms: number) => base + ms / 1000, [base])
  const toMs = useCallback((x: number) => (x - base) * 1000, [base])
  const all = useMemo((): Range => [toX(info.start), toX(Math.max(info.end, info.start + 1000))], [info, toX])
  const inView = useMemo(() => view && ([toMs(view[0]), toMs(view[1])] as const), [view, toMs])

  const { drawn, busy } = useSeries(id, lines, inView, box, (key, error) => {
    setLines(lines.filter((l) => lineId(l) !== key))
    // one kept from another log isn't asked for now
    if (!restored.current.has(key)) void showMessage('Failed to graph item', `${key}: ${error}`)
  })
  const there = lines.filter((l) => drawn.has(lineId(l)))
  const data = useMemo(() => joinColumns(lines.filter((l) => drawn.has(lineId(l))).map((l) => {
    const s = drawn.get(lineId(l))!
    return { x: Array.from(s.x, toX), y: Array.from(s.y, (v) => (Number.isFinite(v) ? v : null)) }
  })), [drawn, lines, toX])
  const series = there.map((l): PlotSeries => ({ label: lineLabel(l), color: plotColor(l.color), dash: plotDash(l.color), width: 1.5, axis: l.right ? 'right' : 'left', hidden: l.hidden ?? false }))
  const { marks, bands } = useMemo(() => overlays(modes, events, info.end, { modes: modesOn, events: eventsOn, errors, messages }, toX, modeColor), [modes, events, info, modesOn, eventsOn, errors, messages, toX])
  const allMarks = useMemo(() => (picked === undefined ? marks : [...marks, { x: toX(picked), color: '--t1' }]), [marks, picked, toX])

  /** a double press takes it off first: it is put back as it was */
  const removed = useRef<Line>(undefined)
  const toggle = (t: TreeLine, right: boolean) => {
    const at = lines.find((l) => lineId(l) === t.key)
    restored.current.delete(t.key)
    setPreset('')
    removed.current = undefined
    if (at && (at.right || !right)) {
      removed.current = at
      return setLines(lines.filter((l) => l !== at))
    }
    setLines(addLine(lines, { type: t.type, field: t.field!, right, ...(t.bit === undefined ? {} : { bit: t.bit, mask: t.mask! }) }))
  }
  const askModifier = async (key: string, now: string) => {
    const text = await prompt({
      title: `Apply scaler and offset to ${key}`, label: 'Modifier then value, applied in this order, with x + - /. For cm to m with an offset of 50: "/100 +50", "x0.01 +50" or "*0.01,+50"', value: now,
      check: (t) => (t.trim() === '' || parseModifier(t) ? undefined : 'Not a modifier with a value'),
    })
    return text === null ? undefined : text.trim()
  }
  const modify = async (t: Pick<TreeLine, 'key' | 'type' | 'field' | 'bit'>) => {
    if (t.bit !== undefined || t.field === undefined) return
    const last = removed.current && lineId(removed.current) === t.key ? removed.current : undefined
    const was = lines.find((l) => lineId(l) === t.key) ?? last
    const text = await askModifier(t.key, was?.modifier ?? '')
    if (text === undefined) return last && setLines(addLine(lines, last))
    const { modifier: _, color: __, ...line } = was ?? { type: t.type, field: t.field, right: false, color: 0 }
    const rest = lines.map((l) => (l === was ? { ...line, color: l.color } : l))
    setLines(addLine(rest, { ...line, ...(text ? { modifier: text } : {}) }))
  }
  const addExpression = async () => {
    const text = expression.trim()
    const right = text.endsWith(':2'), e = text.replace(/:[12]?$/, '')
    if (!e) return
    const wrong = await services.call('logs.checkExpression', { expression: e }).catch(String)
    if (wrong) return showMessage('This expression can’t be graphed', wrong)
    restored.current.delete(e)
    setLines(addLine(lines, { expression: e, right }))
    setExpression('')
  }
  const own = useMemo(() => {
    try {
      return JSON.parse(saved || '{}') as Record<string, string>
    } catch {
      return {}
    }
  }, [saved])
  // an empty graph is of no preset: the one it had can be picked again
  const empty = lines.length === 0
  useEffect(() => {
    if (empty) setPreset('')
  }, [empty])
  const show = (name: string) => {
    setPreset(name)
    const mine = own[name.slice(1)]
    if (name.startsWith('*') && mine !== undefined) return setLines(restoreLines(mine, info))
    let next: Line[] = []
    for (const i of presets.find((p) => p.name === name)?.items ?? []) next = addLine(next, i.type && i.field ? { type: i.type, field: i.field, right: i.right } : { expression: i.expression ?? i.text, right: i.right })
    restored.current = new Set(next.map(lineId))
    setLines(next)
  }
  const saveGraph = async () => {
    const name = (await prompt({ title: 'Save this graph', label: 'Name', value: preset.replace(/^\*/, ''), check: (t) => (t.trim() ? undefined : 'A name is needed') }))?.trim()
    if (!name) return
    saveGraphs(JSON.stringify({ ...own, [name]: keptLines(lines) }))
    setPreset(`*${name}`)
  }

  /** TP GoToSample: the map's mark, the graph's and the table's row go to a moment. */
  const goTo = async (ms: number, from: 'graph' | 'map' | 'table' | 'list') => {
    if (!Number.isFinite(ms)) return
    setPicked(ms)
    cursor.setState({ at: ms })
    if (from !== 'graph' && view) {
      const half = (view[1] - view[0]) / 2
      const from = Math.max(all[0], Math.min(all[1] - 2 * half, toX(ms) - half))
      setView([from, from + 2 * half])
    }
    if (from !== 'table' && table && below === 'table') {
      const { row } = await services.call('logs.rowAt', { id, types: types ? [types] : [], timeMs: ms })
      grid.current?.show(row)
    }
  }
  const goToLine = async () => {
    const text = await prompt({ title: 'Line no', label: 'Enter Line Number', check: (t) => (/^\d+$/.test(t.trim()) && Number(t) >= 1 && Number(t) <= info.count ? undefined : `A number from 1 to ${info.count}`) })
    if (text === null) return
    setTypes('')
    setTable(true)
    setBelow('table')
    // once the table is there: the effect below, after the render that makes it
    setToLine(Number(text) - 1)
  }
  useEffect(() => {
    if (toLine === undefined || !grid.current) return
    grid.current.show(toLine)
    setToLine(undefined)
  }, [toLine, types, table, below])
  useShortcut('Ctrl+G', 'Go to a line', () => void goToLine())

  const exportGraph = async () => {
    const q = (s: string) => (/[",]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s)
    const rows = (data[0] ?? []).map((x, i) => [rowTime(toMs(x!), info.bootTime), ...data.slice(1).map((c) => c[i] ?? '')].join(','))
    const done = await desktop.call('file.save', { title: 'Save the graph', name: `${info.name}.csv`, filters: [{ name: 'CSV files', extensions: ['csv'] }], text: [['Time', ...there.map((l) => q(lineLabel(l)))].join(','), ...rows].join('\n') + '\n' })
    if (done) toast({ tone: 'success', title: 'Saved', text: done.path })
  }
  const popOut = () => {
    writeSetting(POPPED, info.path)
    desktop.call('window.popOut', { view: 'window:logbrowse', title: `Log Browse · ${info.name}`, width: 1400, height: 900 }).catch((e: unknown) => showError('Log Browse', e))
  }
  const notes = useMemo(() => {
    const values = new Map(params.map((p) => [p.name, p.value]))
    return (type: string, instance: string) => instanceNote(values, () => undefined, type, instance)
  }, [params])
  const menu = useContextMenu((): MenuEntry[] => [
    { label: 'Show all of the log', disabled: !view, onSelect: () => setView(undefined) },
    { label: 'Clear Graph', disabled: !lines.length, onSelect: () => setLines([]) },
    { label: 'Export the graph…', disabled: !there.length, onSelect: () => void exportGraph() },
  ], 'Graph')
  const options = [{ value: '', label: 'Preset graphs' }, ...Object.keys(own).map((n) => ({ value: `*${n}`, label: n, group: 'Saved' })), ...presets.map((p) => ({ value: p.name, label: p.name, group: 'Ready-made' }))]

  const plot = (
    <div className="col grow g6 lb-graph" ref={box}>
      <div className="col grow rel" onContextMenu={menu.onContextMenu}>
        <TimePlot
          label={there.length ? `Graph of ${there.map(lineLabel).join(', ')}` : 'An empty graph'} series={series} data={there.length ? data : [[]]} all={all} view={view} onView={setView} marks={allMarks} bands={bands}
          {...(base ? {} : { xText: sinceText })} onCursor={(x) => cursor.setState({ at: x === undefined ? picked : toMs(x) })} onPick={(x) => void goTo(toMs(x), 'graph')}
        >
          {lines.length === 0 && <div className="lb-hint t3">Press a field at the left to graph it, or take a preset graph.</div>}
          {busy !== undefined && <div className="lb-busy"><ProgressBar value={busy} label="Reading the log" /></div>}
        </TimePlot>
        {menu.menu}
      </div>
      <PlotLegend items={[]}>
        {lines.map((l) => {
          const s = drawn.get(lineId(l))?.stats
          const key = lineId(l)
          return <LegendLine key={key} line={l} text={s && s.count ? `${g4(s.min)} to ${g4(s.max)}, mean ${g4(s.mean)}` : s ? 'nothing here' : '…'} unit={drawn.get(key)?.unit ?? ''}
            onToggle={() => setLines(lines.map((x) => (x === l ? { ...l, hidden: !l.hidden } : x)))} onAxis={() => setLines(lines.map((x) => (x === l ? { ...l, right: !l.right } : x)))}
            onModify={l.field !== undefined && l.bit === undefined ? () => void modify({ key, type: l.type!, field: l.field! }) : undefined} onRemove={() => setLines(lines.filter((x) => x !== l))} />
        })}
      </PlotLegend>
    </div>
  )
  const middle = map ? (
    <Splitter id="logbrowse_map" direction="across" sized="second" initial={460} min={220} minOther={280} label="Between the graph and the map">
      {plot}
      {places ? <LogMap places={places} view={inView} cursor={cursor} onPick={(ms) => void goTo(ms, 'map')} /> : <div className="lb none t3 s12">Reading the positions…</div>}
    </Splitter>
  ) : plot
  const lower = (
    <div className="col grow g6">
      <div className="fx g8">
        <Segmented look="panel" label="Below the graph" value={below} onChange={setBelow} options={[{ value: 'table', label: 'Data Table' }, { value: 'messages', label: 'Messages' }, { value: 'params', label: `Parameters (${params.length})` }]} />
        {below === 'table' && <>
          <Select small label="Show only" width={170} value={types} onChange={setTypes} options={[{ value: '', label: 'All messages' }, ...info.types.map((t) => ({ value: t.name, label: t.name, hint: t.count.toLocaleString() }))]} />
          <Button size="small" onClick={() => void goToLine()}>Go to Line</Button>
        </>}
        {below === 'params' && <Button size="small" disabled={!params.length} onClick={() => void saveParams(info, params)}>Save to File</Button>}
      </div>
      {below === 'table' ? <LogTable key={types} ref={grid} id={id} types={types ? [types] : []} bootTime={info.bootTime} onPick={(r) => void goTo(r.timeMs, 'table')} />
        : below === 'messages' ? <Messages events={events} bootTime={info.bootTime} onPick={(ms) => void goTo(ms, 'list')} /> : <Params params={params} bootTime={info.bootTime} />}
    </div>
  )
  return (
    <div className="lb col g8">
      <div className="fx g8 wrap">
        <Button size="small" icon="folder" onClick={onLoad}>Load A Log</Button>
        <span className="b el name" data-tip={info.path}>{info.name}</span>
        <span className="t2 s12 el">{[info.version, info.frame].filter(Boolean).join(' · ')}{info.skipped > 0 && <span className="yl">{` · ${info.skipped.toLocaleString()} bytes were damaged`}</span>}</span>
        <span className="grow" />
        <Select small label="Preset graphs" width={230} value={preset} onChange={show} options={options} />
        <form className="fx g4" onSubmit={(e) => {
          e.preventDefault()
          void addExpression()
        }}>
          <Field small width={220} aria-label="Expression" placeholder="Expression: sqrt(MAG.MagX**2)" value={expression} onChange={setExpression} />
          <Button size="small" disabled={!expression.trim()} tip="Graph it on the left axis; with :2 after it, on the right" onClick={() => void addExpression()}>Graph</Button>
        </form>
        <MenuButton className="btn sm" entries={[
          { label: 'Save this graph…', disabled: !lines.length, onSelect: () => void saveGraph() },
          ...(preset.startsWith('*') ? [{ label: `Delete ${preset.slice(1)}`, onSelect: () => {
            const { [preset.slice(1)]: _, ...rest } = own
            saveGraphs(JSON.stringify(rest))
            setPreset('')
          } }] : []),
          { label: 'Clear Graph', disabled: !lines.length, onSelect: () => setLines([]) }, { label: 'Export the graph…', disabled: !there.length, onSelect: () => void exportGraph() }, 'divider',
          { label: 'Open another log…', onSelect: () => void chooseLog('Open another log').then((p) => p && browseLog(p)) }, { label: 'Convert this log…', onSelect: () => convertTo('kmz', [info.path]) }, { label: 'In a window of its own', onSelect: popOut },
        ]}>More</MenuButton>
      </div>
      <div className="fx g16 wrap s12">
        <Checkbox checked={map} onChange={setMap}>Map</Checkbox>
        <Checkbox checked={table} onChange={setTable}>Data Table</Checkbox>
        <Checkbox checked={modesOn} onChange={setModes}>Mode</Checkbox>
        <Checkbox checked={errors} onChange={setErrors}>Errors</Checkbox>
        <Checkbox checked={eventsOn} onChange={setEvents}>Events</Checkbox>
        <Checkbox checked={messages} onChange={setMessages}>MSG</Checkbox>
        <Checkbox checked={clock} disabled={info.bootTime === null} onChange={(on) => {
          setView(undefined)
          setClock(on)
        }}>Time of day</Checkbox>
        <span className="grow" />
        {view && <Button size="small" onClick={() => setView(undefined)}>Show all of the log</Button>}
      </div>
      <div className="grow fx lb-body">
        <Splitter id="logbrowse_tree" direction="across" initial={270} min={190} minOther={360} label="Between the fields and the graph">
          <LogTree info={info} docs={docs} lines={lines} notes={notes} onToggle={toggle} onModifier={(t) => void modify(t)} />
          {table ? <Splitter id="logbrowse_table" direction="down" sized="second" initial={260} min={110} minOther={160} label="Between the graph and the table">{middle}{lower}</Splitter> : middle}
        </Splitter>
      </div>
    </div>
  )
}

function LegendLine({ line, text, unit, onToggle, onAxis, onModify, onRemove }: { line: Line; text: string; unit: string; onToggle(): void; onAxis(): void; onModify: (() => void) | undefined; onRemove(): void }) {
  const name = lineLabel(line)
  const menu = useContextMenu((): MenuEntry[] => [
    { label: line.right ? 'On the left axis' : 'On the right axis', onSelect: onAxis }, ...(onModify ? [{ label: 'Scale and offset…', onSelect: onModify }] : []), { label: line.hidden ? 'Show' : 'Hide', onSelect: onToggle }, 'divider', { label: 'Remove Item', onSelect: onRemove },
  ], name)
  return (
    <span className="lb-key" onContextMenu={menu.onContextMenu}>
      <button type="button" aria-pressed={!line.hidden} data-tip={line.hidden ? 'Show it' : 'Hide it'} onClick={onToggle}><i className="plot-mark" style={{ background: `var(${plotColor(line.color)})` }} /><span>{name}</span>{unit && <span className="t3">{unit}</span>}</button>
      <button type="button" className="t3" aria-label={`Axis of ${name}`} data-tip="Change the axis" onClick={onAxis}>{line.right ? 'right' : 'left'}</button>
      <span className="n t2">{text}</span>
      <IconButton icon="x" iconSize={12} label={`Remove ${name}`} onClick={onRemove} />
      {menu.menu}
    </span>
  )
}

const tones = { event: 'cy', error: 'rd', message: '' }
function Messages({ events, bootTime, onPick }: { events: LogEvent[]; bootTime: number | null; onPick(ms: number): void }) {
  const [at, setAt] = useState<number>()
  const columns: Column<LogEvent>[] = [
    { id: 'time', header: 'Time', width: 190, render: (e) => <span className="n s12 t2">{rowTime(e.timeMs, bootTime)}</span> },
    { id: 'kind', header: 'Kind', width: 80, render: (e) => ({ event: 'Event', error: 'Error', message: 'Message' })[e.kind] },
    { id: 'text', header: 'Message', width: 300, grow: true, render: (e) => <span className={tones[e.kind]}>{e.text}</span> },
  ]
  return <VirtualTable label="What happened" rows={events} columns={columns} rowKey={(e) => e.line} rowHeight={26} selected={at} onSelect={(e) => {
    setAt(e.line)
    onPick(e.timeMs)
  }} empty={<EmptyState icon="clock" title="No messages">The log has no messages, events or errors.</EmptyState>} />
}

function Params({ params, bootTime }: { params: LogParam[]; bootTime: number | null }) {
  const [search, setSearch] = useState('')
  const [other, setOther] = useState(false)
  const rows = useMemo(() => {
    const s = search.trim().toUpperCase()
    return params.filter((p) => p.name.includes(s) && (!other || (p.default !== undefined && Math.fround(p.default) !== Math.fround(p.value))))
  }, [params, search, other])
  const columns: Column<LogParam>[] = [
    { id: 'name', header: 'Name', width: 220, render: (p) => p.name, sort: (p) => p.name },
    { id: 'value', header: 'Value', width: 130, align: 'right', render: (p) => <span className={p.default !== undefined && Math.fround(p.default) !== Math.fround(p.value) ? 'n cy' : 'n'}>{paramText(p.value)}</span>, sort: (p) => p.value },
    { id: 'default', header: 'Default', width: 130, align: 'right', render: (p) => <span className="n t2">{p.default === undefined ? '' : paramText(p.default)}</span>, sort: (p) => p.default },
    { id: 'changes', header: 'Changed in the log', width: 260, grow: true, render: (p) => <span className="s12 t2 el">{p.changes.slice(1).map((c) => `${paramText(c.value)} at ${rowTime(c.timeMs, bootTime).split(' ').pop()}`).join(', ')}</span>, sort: (p) => -p.changes.length },
  ]
  return (
    <>
      <div className="fx g12"><Field icon="search" small clearable width={240} aria-label="Search parameters" placeholder="Search parameters" value={search} onChange={setSearch} /><Checkbox checked={other} onChange={setOther}>Not at their default</Checkbox></div>
      <VirtualTable label="Parameters in the log" rows={rows} columns={columns} rowKey={(p) => p.name} rowHeight={26} empty={<EmptyState icon="search" title="No parameters">{params.length ? 'None by that name.' : 'The log has no parameters.'}</EmptyState>} />
    </>
  )
}
async function saveParams(info: OpenLogInfo, params: LogParam[]): Promise<void> {
  try {
    const done = await desktop.call('file.save', { title: 'Save the parameters', name: `${info.name.replace(/\.\w+$/, '')}.param`, filters: [{ name: 'Parameter files', extensions: ['param'] }], text: params.map((p) => `${p.name},${paramText(p.value)}\n`).join('') })
    if (done) toast({ tone: 'success', title: 'Saved', text: done.path })
  } catch (e) {
    await showError('Couldn’t save the parameters', e)
  }
}
