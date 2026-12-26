import './params.css'
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { choicesOf, numberStep } from '@tgcs/core/params/metadata.ts'
import { formatParam } from '@tgcs/core/params/files.ts'
import type { ParamNode } from '@tgcs/core/params/names.ts'
import type { ParamRow } from '@tgcs/core/params/table.ts'
import {
  Button, Checkbox, cx, Dialog, EmptyState, IconButton, MenuButton, Icon, showMessage, Splitter, Tree, useContextMenu, VirtualTable, type Column, type MenuEntry, type TreeNode, type VirtualTableHandle,
} from '../components/index.ts'
import { useShortcut } from '../shell/shortcuts.ts'
import { useForm } from '../stores/form.ts'
import { useDisplay } from '../stores/display.ts'
import { desktop, useParams, useSelectedVehicle, useSetting, useSettingsFrom, writeSetting } from '../stores/index.ts'
import { useOpenedParams } from '../shell/files.ts'
import { askReboot, commitParams, compareWithTable, loadIntoTable, pending, refreshParams, resetToDefault, saveParamFile, writeTable } from './actions.ts'
import { BitsButton, change, OptionSelect, StepButtons, ValueInput } from './editors.tsx'
import { setFavorite } from './favorites.ts'
import { optionsOf, suggestNames } from './format.ts'
import { ParamDetail } from './ParamDetail.tsx'
import { SearchBox } from './SearchBox.tsx'
import { useWanted } from './show.ts'
import { useOnline, useOpenTable } from './tables.ts'

const copy = (text: string) => void desktop.call('clipboard.write', { text }).catch(console.error)

/** TP's names of its columns, in its settings rawparam_<name>_width, which are there only for one that was resized. */
const widthKeys: Record<string, string> = { name: 'Command', value: 'Value', default: 'Default_value', units: 'Units', options: 'Options' }
function useWidths(): [Record<string, number>, (column: string, width: number | undefined) => void] {
  const kept = useSettingsFrom('rawparam_')
  const widths = useMemo(() => Object.fromEntries(Object.entries(widthKeys).flatMap(([id, key]) => {
    const w = Number(kept[`rawparam_${key}_width`])
    return w >= 30 ? [[id, w]] : []
  })), [kept])
  return [widths, (id, w) => widthKeys[id] && writeSetting(`rawparam_${widthKeys[id]}_width`, w ?? null)]
}
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(1200)
  useLayoutEffect(() => {
    if (!ref.current) return
    const o = new ResizeObserver(([e]) => e && e.contentRect.width > 0 && setWidth(e.contentRect.width))
    o.observe(ref.current)
    return () => o.disconnect()
  }, [])
  return [ref, width] as const
}

const count = (n: ParamNode): number => (n.children.length ? n.children.reduce((s, c) => s + count(c), 0) : 1)
/** Groups only: the parameters themselves are in the table. */
const groupNodes = (nodes: readonly ParamNode[]): TreeNode[] => nodes.filter((n) => n.children.length > 0).map((n) => {
  const children = groupNodes(n.children)
  return { id: n.text, label: n.text, end: count(n).toLocaleString('en'), ...(children.length > 0 && { children }) }
})
const ALL = ''

/**
 * Every parameter of the vehicle: CONFIG's Parameters, and FLY's Params tab (`embedded`: without the groups at
 * first and without the panel beside it). TP GCSViews/ConfigurationView/ConfigRawParams.cs, which is both as well.
 */
export function FullParamList({ embedded = false }: { embedded?: boolean }) {
  const vehicle = useSelectedVehicle()
  const online = useOnline(vehicle)
  const params = useParams()
  const t = useOpenTable(embedded ? 'fly' : 'config')
  const { table, version } = t
  const { displayParamCommitButton } = useDisplay()
  const [main, width] = useWidth(), phone = useForm((s) => s.form === 'phone')

  const [search, setSearch] = useState('')
  const typed = useDeferredValue(search)
  const [group, setGroup] = useState(ALL), [sheet, setSheet] = useState(false)
  const [only, setOnly] = useState<'modified' | 'nonDefault'>()
  const [selected, select] = useState<string>()
  const [editing, setEditing] = useState<{ name: string; start?: string | undefined }>()
  const [collapsed, setCollapsed] = useSetting('rawparam_panel1collapsed', false)
  const [embeddedGroups, setEmbeddedGroups] = useState(false)
  const groups = phone ? false : embedded ? embeddedGroups : !collapsed
  const listWidth = width - (groups ? 144 : 0)
  const [widths, setWidth] = useWidths()
  const grid = useRef<VirtualTableHandle>(null)

  // the table is the same one when its contents change: `version` is what tells
  const rows = useMemo(() => (void version, table.rows({ search: typed, group, modified: only === 'modified', nonDefault: only === 'nonDefault' })), [table, version, typed, group, only])
  const size = t.list.size
  const nodes = useMemo((): TreeNode[] => (groups ? [{ id: ALL, label: 'All', end: size.toLocaleString('en') }, ...groupNodes((void params, table.tree).children)] : []), [groups, table, size, params])
  const hasDefaults = useMemo(() => (void version, table.hasDefaults), [table, version])
  const current = table.row(selected ?? '') ?? rows[0]
  const changes = pending(t)

  // the search starts empty each time the page opens
  useEffect(() => () => setSearch(''), [])
  const wanted = useWanted((s) => s.name)
  useEffect(() => {
    if (embedded || wanted === undefined || !params.has(wanted)) return
    useWanted.setState({ name: undefined })
    setSearch('')
    setGroup(ALL)
    setOnly(undefined)
    select(wanted)
    setTimeout(() => grid.current?.scrollTo(wanted))
  }, [embedded, wanted, params])
  const wantedSearch = useWanted((s) => s.search)
  useEffect(() => {
    if (embedded || wantedSearch === undefined) return
    useWanted.setState({ search: undefined })
    setGroup(ALL)
    setOnly(undefined)
    setSearch(wantedSearch)
  }, [embedded, wantedSearch])

  const write = () => void writeTable(t, vehicle)
  const refresh = () => void refreshParams(vehicle, t)
  const showGroups = (on: boolean) => {
    if (embedded) setEmbeddedGroups(on)
    else setCollapsed(!on)
    if (!on) setGroup(ALL)
  }

  const edit = (r: ParamRow | undefined, start?: string) => {
    if (!r) return
    if (r.meta?.readOnly) void change(table, r.name, r.text)
    else setEditing({ name: r.name, start })
  }
  const doneEditing = (byKey: boolean) => {
    setEditing(undefined)
    if (!byKey) return
    grid.current?.focus()
    // a question's window still has the focus, and leaves it nowhere
    setTimeout(() => document.activeElement === document.body && grid.current?.focus(), 50)
  }
  const keys = (e: KeyboardEvent, r: ParamRow | undefined) => {
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() !== 'c' || !r) return
      copy(`${r.name}\t${r.text}`)
    } else if (e.key === 'F2') edit(r)
    else if (/^[\d.+-]$/.test(e.key)) edit(r, e.key)
    else return
    e.preventDefault()
  }
  const row44 = !embedded
  const columns: Column<ParamRow>[] = phone ? [
    { id: 'name', header: 'Name', width: 160, grow: true, sort: (r) => r.name, render: (r) => <span className="col"><span className="id el">{r.name}</span><span className="t2 s12 el">{r.meta?.humanName ?? r.meta?.description}</span></span> },
    { id: 'value', header: 'Value', width: 118, align: 'right', sort: (r) => r.value, render: (r) => <span className="col tparam-value"><span className={cx('n s14 el', r.state === 'failed' ? 'rd' : r.state !== 'same' && 'gn')}>{r.text} {r.meta?.units}</span><span className="t2 s12 el">{choicesOf(r.meta) && optionsOf(r.meta, r.value).now}</span></span> },
  ] : [
    { id: 'name', header: 'Name', width: 154, resizable: true, sort: (r) => r.name, render: (r) => <span className="id sel-text" data-tip={r.meta?.description}>{r.name}</span> },
    {
      id: 'value', header: 'Value', width: embedded ? 110 : 84, align: embedded ? 'left' : 'right', resizable: true, sort: (r) => r.value,
      render: (r) => (embedded || editing?.name === r.name
        ? <ValueInput key={`${r.name}${editing?.start ?? ''}`} table={table} row={r} {...(editing?.name === r.name && { focus: true, start: editing.start, onDone: doneEditing })} />
        : (
          <button type="button" className={cx('val n s14', r.state === 'failed' && 'failed')} tabIndex={-1} aria-label={`${r.name} value ${r.text}`} data-tip={r.state === 'failed' ? 'The vehicle did not take it' : r.meta?.description}
            onClick={() => (r.name === selected ? edit(r) : grid.current?.focus())} onDoubleClick={() => edit(r)}>
            {r.state !== 'same' && params.has(r.name) && <s className="t3">{formatParam(params.get(r.name)!.value, r.type)}</s>}
            <span className={r.state === 'same' ? undefined : 'gn'}>{r.text}</span>
          </button>
        )),
    },
    ...(hasDefaults ? [{ id: 'default', header: 'Default', width: 62, align: 'right' as const, resizable: true, sort: (r: ParamRow) => (r.defaultText === undefined ? undefined : Number(r.defaultText)), render: (r: ParamRow) => <span className="n s14 t3">{r.defaultText ?? 'NaN'}</span> }] : []),
    { id: 'units', header: 'Units', width: 46, resizable: true, sort: (r) => r.meta?.units, render: (r) => <span className="s12 t2">{r.meta?.units}</span> },
    { id: 'options', header: 'Options', width: Math.round(Math.max(150, Math.min(280, (listWidth - 360) * 0.3))), resizable: true, render: (r) => <Options r={r} on={r.name === selected} table={table} /> },
    { id: 'about', header: 'Description', width: 60, grow: true, render: (r) => <span className="s12 t2" data-tip={r.meta?.description}>{r.meta?.description}</span> },
    {
      id: 'fav', header: 'Fav', width: 24, align: 'right', sort: (r) => (r.favorite ? 0 : 1),
      render: (r) => <IconButton icon="star" className={r.favorite ? 'fav on' : 'fav'} iconSize={14} label={`Favorite ${r.name}`} tabIndex={-1} pressed={r.favorite} onClick={() => {
        setFavorite(r.name, !r.favorite)
        grid.current?.focus() // the keys go on working
      }} />,
    },
  ]
  const { onContextMenu, menu } = useContextMenu((): MenuEntry[] => {
    if (!current) return []
    const was = params.get(current.name)
    return [
      { label: 'Edit Value', shortcut: 'F2', disabled: current.meta?.readOnly ?? false, onSelect: () => edit(current) },
      ...(current.state !== 'same' && was ? [{ label: `Back to ${formatParam(was.value, was.type)}`, onSelect: () => table.revert(current.name) }] : []),
      ...(current.defaultText !== undefined ? [{ label: `Use Default, ${current.defaultText}`, disabled: current.meta?.readOnly || current.defaultText === current.text, onSelect: () => void change(table, current.name, current.defaultText!) }] : []),
      { label: 'Favorite', checked: current.favorite, onSelect: () => setFavorite(current.name, !current.favorite) },
      'divider',
      { label: 'Copy Name', onSelect: () => copy(current.name) },
      { label: 'Copy Value', onSelect: () => copy(current.text) },
      { label: 'Copy Name and Value', shortcut: 'Ctrl+C', onSelect: () => copy(`${current.name}\t${current.text}`) },
    ]
  }, 'Parameter')

  const load = () => void loadIntoTable(t, vehicle)
  const opened = useOpenedParams((s) => s.file)
  useEffect(() => {
    if (embedded || !opened) return
    useOpenedParams.setState({ file: undefined })
    void loadIntoTable(t, vehicle, opened)
  }, [embedded, opened, t, vehicle])
  const save = () => void saveParamFile(`${vehicle?.radio ? `TitanLRS-${vehicle.radio}` : vehicle?.versionString.split(' ')[0] || 'parameters'}.param`, table.toFile())
  const compare = () => void compareWithTable(t)
  const reset = () => void resetToDefault(vehicle, params)
  const toggle = (what: 'modified' | 'nonDefault') => (on: boolean) => setOnly(on ? what : undefined)
  const reboot = () => void askReboot(vehicle)
  const commit = () => void commitParams(vehicle)
  const discard = () => table.revert()
  // every action a button: measured with Discard Changes showing, and with Commit Params when it is shown
  const roomy = width >= (displayParamCommitButton ? 990 : 866)
  const tight = width < 420
  const more: MenuEntry[] = [
    ...(roomy ? [] : [
      { label: 'Modified', checked: only === 'modified', onSelect: () => toggle('modified')(only !== 'modified') },
      ...(hasDefaults ? [{ label: 'Not Default', checked: only === 'nonDefault', onSelect: () => toggle('nonDefault')(only !== 'nonDefault') }] : []),
      'divider' as const,
      { label: 'Load', onSelect: load }, { label: 'Save', disabled: size === 0, onSelect: save }, { label: 'Compare', disabled: size === 0, onSelect: compare }, 'divider' as const,
    ]),
    ...(tight ? [{ label: 'Refresh', disabled: !online, onSelect: refresh }] : []),
    // with room for every button, these are buttons too, and there is no menu
    ...(roomy ? [] : [
      { label: 'Reboot', disabled: !online, onSelect: reboot },
      ...(displayParamCommitButton ? [{ label: 'Commit Params', disabled: !online, onSelect: commit }] : []),
      ...(changes > 0 ? [{ label: 'Discard Changes', onSelect: discard }] : []),
      { label: 'Reset', tone: 'danger' as const, disabled: !online, onSelect: reset },
    ]),
  ]
  const drop = (e: DragEvent) => {
    const file = e.dataTransfer.files[0]
    if (!file) return
    e.preventDefault()
    if (/\.(param|parm)$/i.test(file.name)) void loadIntoTable(t, vehicle, file)
    else void showMessage('Load', `${file.name} is not a .param or .parm file.`)
  }
  const list = (
    <VirtualTable
      ref={grid} rows={rows} columns={columns} rowKey={(r) => r.name} label="Parameters" rowHeight={phone ? 60 : row44 ? 44 : 34} selected={current?.name} onSelect={(r) => { select(r.name); if (phone) setSheet(true) }} onActivate={(r) => { if (!phone) edit(r) }} onKey={keys}
      onRowContextMenu={(r, e) => {
        select(r.name)
        onContextMenu(e)
      }}
      rowClass={(r) => (r.state === 'failed' ? 'failed' : undefined)} pinned={(r) => r.favorite} widths={embedded ? {} : widths} {...(!embedded && { onWidth: setWidth })}
      empty={size === 0 ? <EmptyState title="No parameters yet.">Connect to a vehicle, or load a file.</EmptyState> : <EmptyState title="No parameters match." />}
    />
  )
  return (
    <div
      className={cx('param-list', embedded && 'embedded')} onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()} onDrop={drop}
      onKeyDown={(e) => {
        if (!embedded || e.key.toLowerCase() !== 's' || !(e.ctrlKey || e.metaKey)) return
        e.preventDefault()
        e.stopPropagation()
        write()
      }}
    >
      {!embedded && <WriteKey write={write} />}
      <div className="col grow" ref={main}>
        <div className={cx('fx tools nw', roomy ? 'g4' : 'g6')}>
          {!phone && <IconButton icon="list" filled label={groups ? 'Hide the groups' : 'Show the groups'} aria-expanded={groups} onClick={() => showGroups(!groups)} />}
          <SearchBox value={search} onChange={setSearch} label="Search parameters" width={embedded ? 150 : 304} suggest={(text) => suggestNames(params.keys(), text)} />
          {roomy && <Checkbox small checked={only === 'modified'} onChange={toggle('modified')}>Modified</Checkbox>}
          {roomy && hasDefaults && <Checkbox small checked={only === 'nonDefault'} onChange={toggle('nonDefault')}>Not Default</Checkbox>}
          <span className="grow" />
          {roomy && <>
            <Button size="small" onClick={load}>Load</Button>
            <Button size="small" disabled={size === 0} onClick={save}>Save</Button>
            <Button size="small" disabled={size === 0} onClick={compare}>Compare</Button>
          </>}
          {!tight && <Button size="small" disabled={!online} onClick={refresh}>Refresh</Button>}
          {roomy && changes > 0 && <IconButton icon="undo" label="Discard Changes" onClick={discard} />}
          <Button size="small" variant="danger" disabled={!online || changes === 0} busy={t.writing} count={changes > 0 && !t.writing ? changes : undefined} onClick={write}>{t.writing ? 'Writing...' : 'Write'}</Button>
          {more.length > 0 && <MenuButton className="ib" label="More" placement="below-end" entries={more}><Icon name="more" /></MenuButton>}
          {roomy && <>
            <span className="rule" />
            {displayParamCommitButton && <Button size="small" disabled={!online} onClick={commit}>Commit Params</Button>}
            <Button size="small" disabled={!online} onClick={reboot}>Reboot</Button>
            <Button size="small" variant="danger-text" disabled={!online} onClick={reset}>Reset</Button>
          </>}
        </div>
        {groups ? (
          <Splitter id={embedded ? 'params-groups-fly' : 'params-groups'} direction="across" initial={140} min={90} minOther={240} label="Groups">
            <Tree className="groups" nodes={nodes} pickGroups selected={group} onSelect={setGroup} label="Groups" />
            {list}
          </Splitter>
        ) : list}
        {menu}
      </div>
      {phone && sheet && current && <Dialog title={current.name} onClose={() => setSheet(false)} footer={<>
        {current.defaultText !== undefined && !current.meta?.readOnly && <Button size="large" disabled={current.defaultText === current.text} onClick={() => void change(table, current.name, current.defaultText!)}>Default</Button>}
        <Button size="large" variant="primary" disabled={!online || changes === 0} busy={t.writing} onClick={() => { write(); setSheet(false) }}>{changes > 1 ? `Write ${changes} changes` : `Write ${current.text}`}</Button>
      </>}><div className="param-list tparam col g12"><ParamDetail table={table} row={current} onVehicle={params.get(current.name)?.value ?? current.value} offline={!vehicle} /></div></Dialog>}
      {!embedded && !phone && current && <aside className="detail col g12" aria-label={current.name}><ParamDetail table={table} row={current} onVehicle={params.get(current.name)?.value ?? current.value} offline={!vehicle} /></aside>}
    </div>
  )
}
function WriteKey({ write }: { write(): void }) {
  useShortcut('Ctrl+S', 'Write the changed parameters', write)
  return null
}

function Options({ r, on, table }: { r: ParamRow; on: boolean; table: Parameters<typeof ValueInput>[0]['table'] }) {
  const choices = choicesOf(r.meta)
  const { now, all } = optionsOf(r.meta, r.value)
  if (on && choices) return choices.areBits ? <BitsButton table={table} row={r} text={now} /> : <OptionSelect table={table} row={r} small />
  if (on && numberStep(r.meta)) return <span className="fx g6"><span className="n s12 t2 el grow">{all}</span><StepButtons table={table} row={r} /></span>
  // one line: the option that is set, or the range; every option is in the detail view, and in the tip
  const line = now || (choices && !choices.areBits ? '' : all)
  return <span className="col" data-tip={choices?.all.slice(0, 30).map((c) => `${c.value}: ${c.name}`).join('\n')}>{line && <span className={cx('n s12 el', !now && 't2')}>{line}</span>}</span>
}
