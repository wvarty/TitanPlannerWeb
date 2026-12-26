/** Every log of the log folder, with its flight on a little map and how long and how far it went. TP Log/LogIndex.cs, LogIndexList.cs. */
import './logs.css'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { LogIndexEntry } from '@tgcs/core/api/services-logs.ts'
import { durationText, logDateText, typeFolderName } from '@tgcs/core/logs/index-text.ts'
import { Button, Checkbox, confirm, EmptyState, Field, ProgressBar, showMessage, useContextMenu, VirtualTable, type Column } from '../components/index.ts'
import { modeColor } from '../fly/summary/facts.ts'
import { sizeText } from '../fly/tlogs/log-index.ts'
import { pickProvider, useProviders } from '../map/index.ts'
import { tileUrl } from '../stores/browser.ts'
import { desktop, services, useSetting } from '../stores/index.ts'
import { browseLog, chooseFolder, fileName, showInFolder } from './open.tsx'
import { convertTo } from './run.ts'
import { thumbOf } from './thumb.ts'
import { countText } from './vehicle-logs.ts'
import { css } from '../theme/tokens.ts'

type Sound = Extract<LogIndexEntry, { damaged: false }>
const sound = (e: LogIndexEntry): Sound | undefined => (e.damaged ? undefined : e)
const meters = (v: number | null | undefined) => (v == null ? '' : `${Math.round(v).toLocaleString()} m`)
const SIDE = 60

const Thumbnail = memo(function Thumbnail({ log }: { log: Sound }) {
  const [type] = useSetting('MapType', '')
  const map = pickProvider(useProviders(), type)
  const ids = map?.layers?.length ? map.layers : map ? [map.id] : []
  const thumb = useMemo(() => thumbOf(log.track, SIDE, Math.min(18, map?.maxZoom ?? 18)), [log, map])
  if (!thumb) return <span className="li-map t3 s11">No map</span>
  return (
    <svg className="li-map" viewBox={`0 0 ${SIDE} ${SIDE}`} role="img" aria-label="Where it flew">
      {ids.flatMap((id) => thumb.tiles.map((t) => <image key={`${id} ${t.x} ${t.y}`} href={tileUrl(id, t.z, t.x, t.y)} x={t.left * SIDE} y={t.top * SIDE} width={t.size * SIDE + 0.2} height={t.size * SIDE + 0.2} />))}
      {thumb.pieces.map((p, i) => <polyline key={`c${i}`} points={p.points} className="case" />)}
      {thumb.pieces.map((p, i) => {
        const c = modeColor(log.modes[p.mode] ?? '')
        return <polyline key={i} points={p.points} style={{ stroke: c === '--t3' ? css('map.label') : `var(${c})` }} />
      })}
      {thumb.start && <circle cx={thumb.start[0]} cy={thumb.start[1]} r="2" style={{ fill: css('map.label') }} />}
    </svg>
  )
})

export default function LogIndex() {
  const [logs, setLogs] = useState<readonly LogIndexEntry[]>([])
  const [busy, setBusy] = useState<{ percent: number; text: string } | undefined>({ percent: -1, text: 'Looking for logs' })
  const [error, setError] = useState('')
  const [root, setRoot] = useState('')
  /** another folder than the log folder, only while the window is open */
  const [folder, setFolder] = useState<string>()
  const [search, setSearch] = useState('')
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [at, setAt] = useState<string>()
  const stop = useRef<AbortController>(undefined)
  const scan = useCallback(() => {
    stop.current?.abort()
    const mine = (stop.current = new AbortController())
    setBusy({ percent: -1, text: 'Looking for logs' })
    setError('')
    const seen = new Map<string, LogIndexEntry>()
    let shown = 0
    desktop.call('app.info', {}).then((i) => setRoot(i.logDir), console.warn)
    services.call('logs.index', folder ? { folder } : {}, { signal: mine.signal, onProgress: (p) => {
      if (stop.current !== mine) return
      for (const l of p.logs) seen.set(l.path, l)
      setBusy({ percent: p.percent, text: p.text })
      // thousands of them come faster than a list is drawn
      if (Date.now() - shown < 500) return
      shown = Date.now()
      setLogs([...seen.values()])
    } }).then((all) => stop.current === mine && setLogs(all), (e: unknown) => {
      if (stop.current !== mine) return
      setLogs([...seen.values()])
      if (!mine.signal.aborted) setError(e instanceof Error ? e.message : String(e))
    }).finally(() => stop.current === mine && setBusy(undefined))
  }, [folder])
  useEffect(() => {
    scan()
    return () => {
      const was = stop.current
      stop.current = undefined
      was?.abort()
    }
  }, [scan])

  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean)
    return logs.filter((l) => {
      const s = sound(l)
      const text = `${l.name} ${l.folder} ${s ? `${typeFolderName(s.vehicle)} ${logDateText(s.date)} ${s.modes.join(' ')}` : "can't be read damaged"}`.toLowerCase()
      return words.every((w) => text.includes(w))
    })
  }, [logs, search])
  const chosen = logs.filter((l) => ticked.has(l.path))
  const counted = (chosen.length ? chosen : shown).flatMap((l) => sound(l) ?? [])
  const total = (of: (s: Sound) => number | null) => counted.reduce((n, s) => n + (of(s) ?? 0), 0)
  const tick = (l: LogIndexEntry) => setTicked((was) => {
    const next = new Set(was)
    if (!next.delete(l.path)) next.add(l.path)
    return next
  })
  const remove = async (list: readonly LogIndexEntry[]) => {
    if (!(await confirm({ title: 'Delete logs', text: `Do you really want to delete ${countText(list.length, 'log')}? ${list.length === 1 ? 'Its picture and .rlog are' : 'Their pictures and .rlog files are'} deleted as well.`, action: 'Delete', danger: true }))) return
    const { failed } = await services.call('logs.delete', { paths: list.map((l) => l.path), ...(folder ? { folder } : {}) }).catch((e: unknown) => ({ failed: [e instanceof Error ? e.message : String(e)] }))
    const gone = new Set(list.map((l) => l.path).filter((p) => !failed.includes(p)))
    if (failed.length > 0) await showMessage('Delete logs', `Not everything could be deleted:\n${failed.slice(0, 10).map(fileName).join('\n')}${failed.length > 10 ? `\nand ${failed.length - 10} more` : ''}`)
    setTicked(new Set())
    if (failed.length === 0) setLogs((all) => all.filter((l) => !gone.has(l.path)))
    else scan()
  }
  const look = (next: string | undefined) => {
    if (next === folder) return scan()
    setLogs([])
    setTicked(new Set())
    setFolder(next)
  }
  const pressed = useRef<LogIndexEntry>(undefined)
  const menu = useContextMenu(() => {
    const here = pressed.current
    return !here ? [] : [
    { label: 'View Log', disabled: here.damaged, onSelect: () => browseLog(here.path) }, { label: 'Open Log Folder', onSelect: () => showInFolder(here.path) },
    { label: 'Copy path', onSelect: () => void desktop.call('clipboard.write', { text: here.path }).catch(console.warn) }, 'divider', { label: 'Delete…', tone: 'danger', onSelect: () => void remove([here]) },
    ]
  }, 'Log')
  const columns: Column<LogIndexEntry>[] = [
    { id: 'tick', header: <Checkbox label="Select every log" checked={shown.length > 0 && shown.every((l) => ticked.has(l.path))} onChange={(on) => setTicked(on ? new Set(shown.map((l) => l.path)) : new Set())} />, width: 30, render: (l) => <Checkbox label={`Select ${l.name}`} checked={ticked.has(l.path)} onChange={() => tick(l)} /> },
    { id: 'map', header: '', width: 68, render: (l) => (l.damaged ? <span className="li-map t3 s11">No map</span> : <Thumbnail log={l} />) },
    { id: 'name', header: 'File Name', width: 140, grow: true, sort: (l) => l.name, render: (l) => <span className="col li-name"><span className="b el" data-tip={l.path}>{l.name}</span><span className="s11 t3 el">{l.folder}</span></span> },
    { id: 'date', header: 'Date', width: 140, sort: (l) => sound(l)?.date ?? undefined, render: (l) => <span className="n s12">{logDateText(sound(l)?.date ?? null)}</span> },
    { id: 'vehicle', header: 'Vehicle', width: 120, sort: (l) => sound(l)?.vehicle, render: (l) => (l.damaged ? <span className="rd">Can't be read</span> : <span className="el">{typeFolderName(l.vehicle)}{l.sysid === null ? '' : <span className="t3"> {l.sysid}</span>}</span>) },
    { id: 'air', header: 'Time in Air', width: 88, align: 'right', sort: (l) => sound(l)?.airTime ?? undefined, render: (l) => <span className="n">{sound(l)?.airTime == null ? '' : durationText(sound(l)!.airTime!)}</span> },
    { id: 'distance', header: 'Distance', width: 84, align: 'right', sort: (l) => sound(l)?.distance ?? undefined, render: (l) => <span className="n">{meters(sound(l)?.distance)}</span> },
    { id: 'away', header: 'Max from Home', width: 108, align: 'right', sort: (l) => sound(l)?.mostAway ?? undefined, render: (l) => <span className="n">{meters(sound(l)?.mostAway)}</span> },
    { id: 'duration', header: 'Duration', width: 80, align: 'right', sort: (l) => sound(l)?.duration, render: (l) => <span className="n t2">{l.damaged ? '' : durationText(l.duration)}</span> },
    { id: 'photos', header: 'Photos', width: 60, align: 'right', sort: (l) => sound(l)?.photos, render: (l) => <span className="n t2">{sound(l)?.photos || ''}</span> },
    { id: 'size', header: 'Size', width: 76, align: 'right', sort: (l) => l.size, render: (l) => <span className="n t2">{sizeText(l.size)}</span> },
    { id: 'view', header: '', width: 104, align: 'right', render: (l) => <Button size="small" disabled={l.damaged} onClick={() => browseLog(l.path)}>View Log</Button> },
  ]
  return (
    <div className="li col g8">
      <div className="fx g10">
        <Button size="small" disabled={!folder} onClick={() => look(undefined)}>Default Folder</Button>
        <Button size="small" onClick={() => void chooseFolder('Choose Folder').then((p) => p && look(p))}>Choose Folder…</Button>
        <span className="t2 s12 el">{(folder ?? root) && `${folder ?? root} and the folders under it`}</span><span className="grow" />
        <Field icon="search" small clearable width={220} aria-label="Search logs" placeholder="Search logs" value={search} onChange={setSearch} />
        <Button size="small" disabled={busy !== undefined} onClick={scan}>Refresh</Button>
      </div>
      <div className="col grow" onContextMenu={menu.onContextMenu}>
        <VirtualTable label="Logs" rows={shown} columns={columns} rowKey={(l) => l.path} rowHeight={72} selected={at} onSelect={(l) => setAt(l.path)} onActivate={(l) => !l.damaged && browseLog(l.path)} onRowContextMenu={(l) => { pressed.current = l }} rowClass={(l) => (l.damaged ? 'bad' : undefined)}
          empty={!busy && <EmptyState icon={error ? 'warn' : 'folder'} title={error ? 'The log folder could not be read' : 'No logs'}>{error || (search ? 'None matches the search.' : 'There are no logs in this folder.')}</EmptyState>} />
        {menu.menu}
      </div>
      {busy && <div className="fx g10"><span className="s12 t2 nw" role="status">{busy.text}</span><span className="grow"><ProgressBar value={busy.percent} label="Reading logs" /></span><Button size="small" onClick={() => stop.current?.abort()}>Stop</Button></div>}
      <div className="fx g12">
        <span className="b">{countText(chosen.length || shown.length, 'log')}{chosen.length > 0 && ' selected'}</span>
        <span className="t2 s12">{durationText(total((s) => s.airTime))} in the air  ·  {meters(total((s) => s.distance))}</span>
        <span className="grow" />
        <Button size="small" disabled={chosen.length === 0} onClick={() => convertTo('kmz', chosen.map((l) => l.path))}>Convert…</Button>
        <Button size="small" variant="danger-text" disabled={chosen.length === 0 || busy !== undefined} onClick={() => void remove(chosen)}>Delete Selected</Button>
      </div>
    </div>
  )
}
