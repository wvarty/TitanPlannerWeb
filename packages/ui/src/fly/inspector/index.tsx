import './inspector.css'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import type { MessageRate, VehicleInfo } from '@tgcs/core/api/link.ts'
import { sentKey } from '@tgcs/core/api/link-tools.ts'
import { messageById, type FieldDef } from '@tgcs/core/mavlink/payload.ts'
import { cx, Dialog, EmptyState, Field, Icon, Select, Splitter, Switch, toast } from '../../components/index.ts'
import { desktop, link, useLinks, useSetting, useVehicleList } from '../../stores/index.ts'
import { closeWindow, showNode } from '../../windows/WindowHost.tsx'
import { FieldGraph } from './FieldGraph.tsx'
import { componentName, fieldKeyTitle, fieldsOf, formatBandwidth, formatField, formatRate, isGraphable, matches, type FieldKey } from './fields.ts'
import { readings, watch } from './watch.ts'

const REFRESH = 250
const GCS = 190
const ALL = ''
type Docs = Record<string, { desc?: string; fields?: Record<string, string> }>

interface Line {
  id: string
  level: 1 | 2 | 3
  vehicle: VehicleInfo
  open?: boolean
  label: string
  rate?: MessageRate
  field?: FieldDef
  /** what `opened` has it under: one that a search opened is open for the search only */
  foldId: string
}

/** The messages each component sends with their rates, their fields with the last values, and a graph of one. TP MAVLinkInspectorControl.cs. */
export default function Inspector() {
  const heard = useVehicleList()
  const [own, setOwn] = useState(false)
  const gcs = useSetting('gcsid', 255)[0]
  const links = useLinks((s) => s.links)
  // what the planner sends, as a component of each link
  const vehicles = useMemo(() => (own ? [...heard, ...[...new Set(heard.map((v) => v.linkId))].map((linkId): VehicleInfo => ({ ...heard.find((v) => v.linkId === linkId)!, key: sentKey(linkId), sysid: gcs, compid: GCS }))] : heard), [heard, own, gcs])
  const [search, setSearch] = useState('')
  const [only, setOnly] = useState(ALL)
  const [opened, setOpened] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [current, setCurrent] = useState<string>()
  const [shape, setShape] = useState({ across: false, size: 250 })
  const rates = useRates(vehicles)
  const docs = useDocs()
  const box = useRef<HTMLDivElement>(null)
  const tree = useRef<HTMLDivElement>(null)

  const shown = vehicles.filter((v) => only === ALL || `${v.linkId}/${v.sysid}` === only)
  const searching = search.trim() !== ''
  const severalLinks = new Set(vehicles.map((v) => v.linkId)).size > 1
  const lines: Line[] = []
  for (const v of shown) {
    const all = [...(rates.get(v.key) ?? [])].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    const left = all.flatMap((rate) => {
      const def = messageById(rate.msgid)
      const fields = def ? fieldsOf(def) : []
      const found = matches(rate.name, fields, search)
      // a search that finds fields opens their message, until it is cleared
      return found ? [{ rate, fields: found, byField: searching && found !== fields }] : []
    })
    if (searching && left.length === 0) continue
    const open = searching || (opened.get(v.key) ?? shown.length === 1)
    const name = componentName(v.compid)
    lines.push({ id: v.key, foldId: v.key, level: 1, vehicle: v, open, label: `${v.key === sentKey(v.linkId) ? 'Sent by the planner: ' : ''}Vehicle ${v.sysid}, component ${v.compid}${name ? ` ${name}` : ''}${severalLinks ? `, ${links[v.linkId]?.label ?? v.linkId}` : ''}` })
    if (!open) continue
    for (const { rate, fields, byField } of left) {
      const id = `${v.key} ${rate.msgid}`
      const foldId = byField ? `${id} ${search}` : id
      const isOpen = opened.get(foldId) ?? byField
      lines.push({ id, foldId, level: 2, vehicle: v, open: isOpen, label: `${rate.name} (#${rate.msgid})`, rate })
      if (isOpen) for (const field of fields) lines.push({ id: `${id} ${field.name}`, foldId: '', level: 3, vehicle: v, label: field.name, rate, field })
    }
  }
  const at = lines.find((l) => l.id === current)
  const key = useMemo<FieldKey | undefined>(
    () => (at?.field && at.rate && isGraphable(at.field) ? { vehicle: at.vehicle.key, sysid: at.vehicle.sysid, compid: at.vehicle.compid, msgid: at.rate.msgid, message: at.rate.name, field: at.field.name } : undefined),
    // the id says all of it; the line is a new object each time
    [at?.id, at?.field],
  )

  const watched = JSON.stringify(lines.filter((l) => l.level === 2 && l.open).map((l) => [l.vehicle.key, l.rate!.name]))
  useWatched(watched)
  useEffect(() => {
    const el = box.current
    if (!el) return
    // beside the list where there is clearly more width than height, with a little over half of it
    const fit = () => {
      const across = el.clientWidth > el.clientHeight * 1.2
      setShape({ across, size: Math.round((across ? el.clientWidth : el.clientHeight) * 0.55) })
    }
    fit()
    const sizes = new ResizeObserver(fit)
    sizes.observe(el)
    return () => sizes.disconnect()
  }, [])

  const toggle = (l: Line, open = !l.open) => setOpened(new Map(opened).set(l.foldId, open))
  const go = (i: number) => {
    const l = lines[Math.max(0, Math.min(lines.length - 1, i))]
    if (!l) return
    setCurrent(l.id)
    tree.current?.querySelector(`[data-line="${CSS.escape(l.id)}"]`)?.scrollIntoView({ block: 'nearest' })
  }
  const keys = (e: KeyboardEvent) => {
    const i = lines.findIndex((l) => l.id === current)
    const l = lines[i]
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i < 0 ? 0 : i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(lines.length - 1)
    else if (e.key === 'ArrowRight' && l && l.level < 3) {
      if (l.open) go(i + 1)
      else toggle(l, true)
    } else if (e.key === 'ArrowLeft' && l) {
      if (l.level < 3 && l.open) toggle(l, false)
      else go(lines.findLastIndex((p, n) => n < i && p.level < l.level))
    } else if ((e.key === 'Enter' || e.key === ' ') && l && l.level < 3) toggle(l)
    else if (e.key === 'Escape' && current !== undefined) setCurrent(undefined)
    else if (e.key.toLowerCase() === 'c' && (e.ctrlKey || e.metaKey) && l) {
      desktop.call('clipboard.write', { text: copyText(l) }).then(() => toast({ key: 'copied', title: 'Copied' }), console.error)
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  const past = (e: MouseEvent) => {
    if (e.target === e.currentTarget) setCurrent(undefined)
  }

  const systems = [...new Map(vehicles.map((v) => [`${v.linkId}/${v.sysid}`, `Vehicle ${v.sysid}${severalLinks ? `, ${links[v.linkId]?.label ?? v.linkId}` : ''}`]))]
  const list = (
    <div
      className="insp-tree" key="tree" ref={tree} role="tree" aria-label="Messages" tabIndex={0} onKeyDown={keys} onClick={past}
      aria-activedescendant={at ? lineId(at.id) : undefined}
    >
      {lines.map((l) => (
        <div
          key={l.id} id={lineId(l.id)} data-line={l.id} role="treeitem" aria-level={l.level} aria-expanded={l.open} aria-selected={l.id === current}
          className={cx('row', l.field && 'f', l.id === current && 'on')} style={{ height: l.level === 2 ? 28 : 26, ...(l.level !== 2 ? { border: 0 } : {}), ...(l.field ? { paddingLeft: 38 } : {}) }}
          data-tip={docs && l.rate ? (l.field ? docs[l.rate.name]?.fields?.[l.field.name] : docs[l.rate.name]?.desc) || undefined : undefined}
          onClick={() => {
            setCurrent(l.id)
            if (!l.field) toggle(l)
          }}
        >
          {!l.field && <Icon name="right" size={14} className={cx('t3', l.open && 'turn')} />}
          <span className={cx('s12 el', l.level === 1 ? 'b' : 'id', l.field && l.id !== current && 't2')}>{l.label}</span>
          <span className="grow" />
          {l.level === 1 && <span className="n s12 t3 nw">{rates.get(l.vehicle.key)?.length ?? 0} messages</span>}
          {l.level === 2 && <><span className="n s12 t2 nw">{formatRate(l.rate!.hz)}</span><span className="n s12 t3 nw" style={{ width: 62, textAlign: 'right' }}>{formatBandwidth(l.rate!.bps)}</span></>}
          {l.field && <><span className="n s14 cy v">{valueOf(l)}</span><span className="s11 t2 nw" style={{ minWidth: 34 }}>{l.field.units}</span></>}
        </div>
      ))}
      {lines.length === 0 && (searching
        ? <EmptyState icon="search" title="Nothing found">No message or field has “{search.trim()}” in its name.</EmptyState>
        : <EmptyState icon="plug" title="No messages">The messages of every vehicle that is connected show here.</EmptyState>)}
    </div>
  )
  return (
    <div className="col grow inspector">
      <div className="fx g6">
        <Field className="grow" icon="search" placeholder="Search messages and fields" aria-label="Search messages and fields" clearable value={search} onChange={setSearch} />
        <Select label="Vehicle" width={118} value={only} onChange={setOnly} options={[{ value: ALL, label: 'All vehicles' }, ...systems.map(([value, label]) => ({ value, label }))]} />
        <span className="fx g6 s12 nw" data-tip="Also list what the planner sends"><Switch checked={own} onChange={setOwn} label="GCS traffic" />GCS traffic</span>
      </div>
      <div className="col grow" ref={box}>
        {key ? (
          <Splitter key={String(shape.across)} id={shape.across ? 'InspectorAcross' : 'InspectorDown'} direction={shape.across ? 'across' : 'down'} sized="second" initial={shape.size} min={shape.across ? 260 : 190} minOther={shape.across ? 220 : 90} label="Size of the graph">
            {[list, <FieldGraph key={`${key.vehicle} ${fieldKeyTitle(key)}`} k={key} onPopOut={() => showGraph(key)} />]}
          </Splitter>
        ) : list}
      </div>
    </div>
  )
}

const lineId = (id: string) => `insp-${id.replace(/\W+/g, '_')}`
const valueOf = (l: Line): string => formatField(l.field!, readings(l.vehicle.key, l.rate!.name).at(-1)?.data)
/** TP CopySelected: the line as it reads. */
const copyText = (l: Line): string =>
  l.field ? `${l.label}\t${[valueOf(l), l.field.units].filter(Boolean).join(' ')}` : l.rate ? `${l.label}\t${formatRate(l.rate.hz)}\t${formatBandwidth(l.rate.bps)}` : l.label

/** A field's graph in a window of its own, which goes on when the inspector shows something else. TP MAVLinkGraphWindow.cs. */
export function showGraph(k: FieldKey): void {
  const id = `graph:${k.vehicle} ${k.msgid} ${k.field}`
  showNode(id, (at) => (
    <Dialog title={fieldKeyTitle(k)} width={720} modal={false} at={at} onClose={() => closeWindow(id)}>
      <div className="col graph-window"><FieldGraph k={k} /></div>
    </Dialog>
  ))
}

/** Asked for again and again, which also redraws the values. */
function useRates(vehicles: readonly VehicleInfo[]): ReadonlyMap<string, readonly MessageRate[]> {
  const [rates, setRates] = useState<ReadonlyMap<string, readonly MessageRate[]>>(new Map())
  const keys = vehicles.map((v) => v.key).join('\n')
  useEffect(() => {
    let stopped = false, timer: number | undefined
    const ask = async () => {
      const list = keys === '' ? [] : keys.split('\n')
      // one that has just gone has none
      const all = await Promise.all(list.map(async (k) => [k, await link.call('inspector.rates', { vehicle: k }).catch(() => [])] as const))
      if (stopped) return
      setRates(new Map(all))
      timer = window.setTimeout(() => void ask(), REFRESH)
    }
    void ask()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [keys])
  return rates
}
function useWatched(list: string): void {
  const held = useRef(new Map<string, () => void>())
  useEffect(() => {
    const want = new Map((JSON.parse(list) as [string, string][]).map((w) => [w.join(' '), w]))
    // those still open keep what was read of them
    for (const [k, [vehicle, message]] of want) if (!held.current.has(k)) held.current.set(k, watch(vehicle, message))
    for (const [k, stop] of held.current) if (!want.has(k)) {
      stop()
      held.current.delete(k)
    }
  }, [list])
  useEffect(() => {
    const all = held.current
    return () => {
      for (const stop of all.values()) stop()
      all.clear()
    }
  }, [])
}
/** What the messages and fields are for, as their tooltips. */
function useDocs(): Docs | undefined {
  const [docs, setDocs] = useState<Docs>()
  useEffect(() => {
    let stale = false
    import('@tgcs/core/mavlink/generated/docs.json').then((m) => {
      if (!stale) setDocs(m.default.messages as Docs)
    }, console.error)
    return () => {
      stale = true
    }
  }, [])
  return docs
}
