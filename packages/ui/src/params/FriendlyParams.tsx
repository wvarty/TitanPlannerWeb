import './params.css'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { isBitSet } from '@tpn/core/params/choices.ts'
import { formatParam } from '@tpn/core/params/files.ts'
import { choicesOf } from '@tpn/core/params/metadata.ts'
import type { Param } from '@tpn/core/params/param.ts'
import { Button, cx, EmptyState, Field, Popover, Segmented, Splitter, Tree, VirtualTable, type Column } from '../components/index.ts'
import { navigate } from '../shell/navigation.ts'
import { useShortcut } from '../shell/shortcuts.ts'
import { useParams, useSelectedVehicle } from '../stores/index.ts'
import { refreshParams } from './actions.ts'
import { ParamBits, ParamControl } from './controls.tsx'
import { useFavorites } from './favorites.ts'
import { ALL, FAVORITES, findFriendly, friendlyList, groupNames, groupsOf, isOutside, prefixOf, type Friendly, type Mode } from './friendly.ts'
import { useMeta } from './meta.ts'
import { useOnline } from './tables.ts'
import { flushParams, writeParam } from './write.ts'

const named = new Set(Object.values(groupNames))
const readable = (f: Friendly, p: Param, value = p.value) => choicesOf(f.meta)?.all.find((c) => c.value === value)?.name ?? formatParam(value, p.type)
type Say = (title: string, from: string, to: string) => void

/** The parameters most people set, or those for tuning, by what they are called; each change is written as it is made. TP ConfigFriendlyParams.cs. */
export function FriendlyParams({ mode }: { mode: Mode }) {
  const vehicle = useSelectedVehicle()
  const online = useOnline(vehicle)
  const params = useParams()
  const metaOf = useMeta()
  const favorites = useFavorites()
  const [search, setSearch] = useState('')
  const typed = useDeferredValue(search)
  const [picked, setGroup] = useState(ALL)
  const [last, setLast] = useState('')
  const [selected, select] = useState<string>()
  // what each was as the page opened
  const [was, setWas] = useState<{ vehicle: string | undefined; values: ReadonlyMap<string, Param> }>({ vehicle: undefined, values: new Map() })
  const key = vehicle && JSON.stringify(vehicle.key)
  if (was.vehicle !== key || was.values.size === 0 && params.size > 0) setWas({ vehicle: key, values: params })

  useShortcut('Ctrl+S', 'Write the changed parameters', () => {
    // they are written as they are changed, but for the one still being typed
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    flushParams()
  })
  useEffect(() => () => {
    flushParams()
    setLast('')
    setWas({ vehicle: undefined, values: new Map() })
  }, [])

  const names = useMemo(() => [...params.keys()].join(), [params])
  const list = useMemo(() => friendlyList(names.split(','), metaOf, favorites, mode), [names, metaOf, favorites, mode])
  const groups = useMemo(() => groupsOf(list), [list])
  const group = groups.some((g) => g.group === picked) ? picked : ALL
  const rows = useMemo(() => findFriendly(list, typed, group), [list, typed, group])
  const other = mode === 'Standard' ? 'Advanced Params' : 'Standard Params'
  const prefixes = group !== ALL && named.has(group) ? [...new Set(list.filter((f) => f.group === group).map((f) => prefixOf(f.name)))].join(', ') : ''
  const say: Say = (title, from, to) => setLast(from === to ? `${title} written` : `${title} written, ${from} to ${to}`)

  const columns: Column<Friendly>[] = [
    { id: 'about', header: 'Parameter', width: 220, grow: true, render: (f) => <span className="col" data-tip={f.about}><span className="el"><span className="s14 b">{f.title}</span> <span className="s11 t3 sel-text">{f.name}</span></span><span className="s12 t2 el">{f.about}</span></span> },
    { id: 'value', header: 'Value', width: 360, align: 'right', render: (f) => <Value f={f} param={params.get(f.name)} was={was.values.get(f.name)} say={say} /> },
  ]
  return (
    <div className="friendly col g12">
      <div className="fx">
        <div className="col grow"><h1 className="h1">{mode === 'Standard' ? 'Standard Params' : 'Advanced Params'}</h1><p className="t2 s12">{mode === 'Standard' ? 'What most vehicles need set.' : 'For tuning and special setups.'} Each change is written to the vehicle as you make it.</p></div>
        <span className="gn s12 el" role="status">{last}</span>
      </div>
      <div className="fx g8">
        <div className="grow"><Field icon="search" clearable value={search} onChange={setSearch} placeholder="Search the names, what they do and their ids" aria-label="Search parameters" /></div>
        <Segmented<Mode> label="Parameters" value={mode} options={[{ value: 'Standard', label: 'Standard' }, { value: 'Advanced', label: 'Advanced' }]} onChange={(m) => navigate('config', m === 'Standard' ? 'standard-params' : 'advanced-params')} />
        <Button disabled={!online} onClick={() => void refreshParams(vehicle)}>Refresh Params</Button>
      </div>
      <Splitter id="friendly-groups" direction="across" initial={190} min={120} minOther={320} label="Groups">
        <Tree className="groups" nodes={groups.map((g) => ({ id: g.group, label: g.group, end: `${g.count}` }))} selected={group} onSelect={setGroup} label="Groups" />
        <div className="col grow list">
          {prefixes && <div className="s11 t3 prefixes">{prefixes}</div>}
          <VirtualTable
            rows={rows} columns={columns} rowKey={(f) => f.name} label="Parameters" rowHeight={54} selected={selected} onSelect={(f) => select(f.name)} pinned={(f) => f.group === FAVORITES}
            empty={list.length === 0 ? <EmptyState icon="list" title="Connect to a vehicle to see its settings." />
              : <EmptyState icon="search" title={group === ALL ? 'Nothing matches.' : `Nothing in ${group} matches.`}>{group === ALL && `${other} and the Full Parameter List have the vehicle's other parameters.`}</EmptyState>}
          />
        </div>
      </Splitter>
    </div>
  )
}

function Value({ f, param, was, say }: { f: Friendly; param: Param | undefined; was: Param | undefined; say: Say }) {
  const [bits, setBits] = useState<Element>()
  if (!param) return null
  const { meta, name, title } = f
  const choices = choicesOf(meta)
  const now = readable(f, param)
  const written = (value: number) => say(title, now, readable(f, param, value))
  const changed = was !== undefined && was.value !== param.value
  return (
    <span className="fx g8 cells">
      {changed && !meta.readOnly && <Button size="small" variant="ghost" tip={`Back to ${readable(f, was)}`} aria-label={`Undo ${name}`} onClick={() => void writeParam(name, was.value).then((ok) => ok && written(was.value))}>Undo</Button>}
      {!choices && meta.range && <span className={cx('n s12', isOutside(param.value, meta.range) ? 'yl' : 't3')}>{meta.range.min} to {meta.range.max}</span>}
      {choices?.areBits ? (
        <>
          <Button size="small" className="bits" disabled={meta.readOnly} aria-label={`${name} bits`} aria-haspopup="dialog" aria-expanded={bits !== undefined} onClick={(e) => setBits(bits ? undefined : e.currentTarget)}>{choices.all.filter((c) => isBitSet(param.value, c.value)).length} of {choices.all.length} set</Button>
          {bits && <Popover anchor={bits} onClose={() => setBits(undefined)} role="dialog" label={`${name} bits`} className="menu" style={{ padding: 12, maxHeight: 420 }}><ParamBits name={name} onWritten={written} /></Popover>}
        </>
      ) : <ParamControl name={name} width={choices ? 180 : 130} disabled={meta.readOnly} onWritten={written} />}
    </span>
  )
}
