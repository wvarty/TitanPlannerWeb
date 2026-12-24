import './tlogs.css'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Button, cx, EmptyState, Icon, IconButton, Segmented, Select, showError, Slider } from '../../components/index.ts'
import DataflashLogs from '../../logs/DataflashLogs.tsx'
import { browseLog } from '../../logs/open.tsx'
import { convertTo } from '../../logs/run.ts'
import { desktop, readField, services, useField, useSetting, useVehicles } from '../../stores/index.ts'
import { buildLogIndex, durationText, nextSpeed, relativeTo, sizeText, speedChoices, type Log, type LogGroup } from './log-index.ts'
import { openLog, setPlayback, useFollowPlayback, usePlayback, usePlaybackLocked } from './playback.ts'

type Line = { group: LogGroup; log?: undefined } | { group: LogGroup; log: Log }
const problem = (title: string) => (e: unknown) => void showError(title, e)

/**
 * The vehicle's logs and the telemetry logs, a page each, chosen under it as in TP (Controls/Logs/LogsPanel.cs). By the
 * maintainer with PLAN's control for Mission, Fence and Rally, as wide as its two names.
 */
export default function Logs() {
  const [page, setPage] = useSetting('FlightData_LogsPage', 0)
  return (
    <div className="col grow tlogs">
      {page === 1 ? <TelemetryLogs /> : <DataflashLogs />}
      <Segmented look="accent" label="Logs" value={page === 1 ? 1 : 0} onChange={setPage} options={[
        { value: 0, label: 'Dataflash Logs', tip: 'The vehicle\'s logs, downloaded over the link, and the tools for logs on this computer' },
        { value: 1, label: 'Telemetry Logs', tip: 'The telemetry logs this computer recorded, played back on the map and the HUD' },
      ]} />
    </div>
  )
}

/** The telemetry logs in the log folder, and the one that plays. TP Controls/Logs/TelemetryLogs.cs. */
function TelemetryLogs() {
  useFollowPlayback()
  const info = usePlayback((s) => s.info)
  const { groups, paths, root, state, scan } = useLogs()
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [picked, setPicked] = useState<string>()
  const [opening, setOpening] = useState(false)
  // looked at again as the selected vehicle arms and disarms
  useField('armed', false)
  useVehicles((s) => s.vehicles)
  const locked = usePlaybackLocked((v) => readField<boolean>('armed', v) === true)

  const lines = useMemo(() => {
    const out: Line[] = []
    for (const group of groups) {
      out.push({ group })
      if (!(folds.get(group.key) ?? group.aside)) for (const log of group.logs) out.push({ group, log })
    }
    return out
  }, [groups, folds])
  const count = groups.reduce((n, g) => n + g.logs.length, 0)

  const play = async (path: string) => {
    if (locked || opening) return
    setOpening(true)
    try {
      await openLog(path)
    } catch (e) {
      await showError('Please load a valid file', e)
    } finally {
      setOpening(false)
    }
  }
  const load = async () => {
    const path = await desktop.call('file.choosePath', { title: 'Load Log', directory: false, filters: [{ name: 'Telemetry log', extensions: ['tlog', 'mavlog'] }, { name: 'All files', extensions: ['*'] }] }).catch(problem('Load Log'))
    if (path) await play(path)
  }
  const pickedPath = picked === undefined ? undefined : paths.get(picked)
  const openName = info?.file.split(/[\\/]/).pop()
  // what is picked and not open is what is meant; else the open one starts and stops
  const other = pickedPath !== undefined && pickedPath !== info?.file
  const playPause = () => {
    if (other) void play(pickedPath)
    else if (info) setPlayback({ playing: !info.playing }).catch(problem('Telemetry Logs'))
  }
  const setSpeed = (speed: number) => void setPlayback({ speed }).catch(problem('Telemetry Logs'))
  const keys = (e: KeyboardEvent) => {
    if (!info || locked || e.target instanceof HTMLInputElement || (e.key !== '+' && e.key !== '=' && e.key !== '-')) return
    e.preventDefault()
    setSpeed(nextSpeed(info.speed, e.key !== '-'))
  }
  const status = locked ? "Telemetry logs can't be played while the vehicle is connected and armed."
    : opening ? 'Opening…'
      : openName ? `Open: ${openName}` : state === 'loading' ? 'Looking through the log folder…' : count ? 'Double-click to play' : undefined
  return (
    <div className="col grow g6" onKeyDown={keys}>
      <div className="fx g6">
        <Button size="small" disabled={!pickedPath && !info} tip="Open it in the log browser, to graph it" onClick={() => browseLog(pickedPath ?? info!.file)}>Graph Log</Button>
        <Button size="small" disabled={!pickedPath && !info} tip="Make a KML, GPX, CSV or other file of it" onClick={() => convertTo('kmz', [pickedPath ?? info!.file])}>Convert…</Button>
        <span className="grow" />
        <Button size="small" tip="Look through the log folder again" onClick={scan}>Refresh</Button>
        <IconButton icon="folder" filled label="Open Log Folder" disabled={!pickedPath && !root} onClick={() => void desktop.call('shell.showItem', { path: pickedPath ?? root }).catch(problem('Open Log Folder'))} />
        <Button size="small" disabled={locked} busy={opening} tip="Play a telemetry log from anywhere" onClick={() => void load()}>Load Log</Button>
      </div>
      <div className="tb">
        <div className="hd cap"><span className="grow">{`Log (${count})`}</span><span className="sys">System</span><span className="len">Length</span><span className="sz">Size</span></div>
        {state === 'failed' ? <EmptyState icon="warn" title="The log folder could not be read" actions={<Button size="small" onClick={scan}>Try again</Button>} />
          : count === 0 && state === 'done' ? <EmptyState icon="folder" title="No logs" />
            : <List lines={lines} picked={picked} open={info ? relativeTo(root, info.file) : undefined} onPick={setPicked} onPlay={(l) => void play(paths.get(l.relativePath)!)}
              isFolded={(g) => folds.get(g.key) ?? g.aside} onFold={(g, folded) => setFolds(new Map(folds).set(g.key, folded))} />}
      </div>
      {status && <div className={cx('s12', locked ? 'yl' : 't2')} role="status">{status}</div>}
      <div className="fx g8">
        <Button size="small" variant={info ? 'primary' : 'default'} icon={info?.playing && !other ? 'pause' : 'play'} disabled={locked || opening || (!info && !other)} onClick={playPause}>{info?.playing && !other ? 'Pause' : 'Play'}</Button>
        <Position locked={locked} />
        <Select small label="Speed" width={74} disabled={!info || locked} value={info?.speed ?? 1} options={speedChoices(info?.speed ?? 1).map((s) => ({ value: s, label: `${s} x` }))} onChange={setSpeed} />
      </div>
    </div>
  )
}

/** Where it is in the log. While the bar is dragged it shows where that would be, and goes there when let go. */
function Position({ locked }: { locked: boolean }) {
  const info = usePlayback((s) => s.info)
  const [drag, setDrag] = useState<number>()
  const length = info ? Math.max(1, info.end - info.start) : 1
  const at = drag ?? (info ? Math.min(length, Math.max(0, info.now - info.start)) : 0)
  const seek = (v: number) => {
    setDrag(undefined)
    if (info) setPlayback({ seek: info.start + v }).catch(problem('Telemetry Logs'))
  }
  return (
    <>
      <span className={cx('n s14', !info && 't3')} style={{ minWidth: 38 }} data-tip={info && new Date(info.start + at).toLocaleString()}>{durationText(at)}</span>
      {/* the slider says it is let go for the pointer and the arrow keys alone */}
      <span className="grow fx" onKeyUp={(e) => drag !== undefined && !e.key.startsWith('Arrow') && seek(drag)}><Slider label="Position in the log" value={at} min={0} max={length} step={Math.max(1, Math.round(length / 1000))} disabled={!info || locked} onChange={setDrag} onCommit={seek} /></span>
      <span className="n s14 t2">{info ? durationText(length) : '–'}</span>
    </>
  )
}

function List({ lines, picked, open, onPick, onPlay, isFolded, onFold }: {
  lines: readonly Line[]; picked: string | undefined; open: string | undefined; onPick(path: string | undefined): void; onPlay(l: Log): void; isFolded(g: LogGroup): boolean; onFold(g: LogGroup, folded: boolean): void
}) {
  const box = useRef<HTMLDivElement>(null)
  const virtual = useVirtualizer({ count: lines.length, getScrollElement: () => box.current, estimateSize: (i) => (lines[i]?.log ? 32 : 26), overscan: 8 })
  useEffect(() => virtual.measure(), [virtual, lines])
  // the group's line is picked by its key, which no log has
  const idOf = (l: Line) => (l.log ? l.log.relativePath : `\0${l.group.key}`)
  const now = lines.findIndex((l) => idOf(l) === picked)
  const keys = (e: KeyboardEvent) => {
    const l = lines[now]
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10, Home: -lines.length, End: lines.length }[e.key]
    if (move !== undefined) {
      const to = Math.max(0, Math.min(lines.length - 1, now < 0 ? 0 : now + move))
      if (!lines[to]) return
      onPick(idOf(lines[to]))
      virtual.scrollToIndex(to)
    } else if (e.key === 'Enter' && l) {
      if (l.log) onPlay(l.log)
      else onFold(l.group, !isFolded(l.group))
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && l) onFold(l.group, e.key === 'ArrowLeft')
    else return
    e.preventDefault()
  }
  return (
    <div className="list" ref={box} role="tree" aria-label="Telemetry logs" tabIndex={0} onKeyDown={keys} aria-activedescendant={now >= 0 ? `tlog-${now}` : undefined}>
      <div style={{ height: virtual.getTotalSize() }} role="presentation">
        {virtual.getVirtualItems().map((item) => {
          const l = lines[item.index]
          if (!l) return null
          const on = item.index === now
          const place = { top: item.start, height: item.size }
          if (!l.log) return (
            <div key={item.key} id={`tlog-${item.index}`} role="treeitem" aria-level={1} aria-selected={on} aria-expanded={!isFolded(l.group)} className={cx('row cap', on && 'on')} style={place} onClick={() => {
              onPick(idOf(l))
              onFold(l.group, !isFolded(l.group))
            }}>
              <Icon name="right" size={12} className={cx(!isFolded(l.group) && 'turn')} /><span className="grow el">{l.group.name}</span><span>{l.group.logs.length}</span>
            </div>
          )
          return (
            <div key={item.key} id={`tlog-${item.index}`} role="treeitem" aria-level={2} aria-selected={on} className={cx('row', on && 'on')} style={place} data-tip={new Date(l.log.start).toLocaleString()} onClick={() => onPick(l.log.relativePath)} onDoubleClick={() => onPlay(l.log)}>
              <span className="id s12 grow el">{l.log.name}{l.log.relativePath === open && <span className="cy"> · open</span>}</span>
              <span className={cx('n s12 sys el', !on && 't2')}>{l.log.system}</span>
              <span className="n s14 len">{l.log.duration === undefined ? '—' : durationText(l.log.duration, true)}</span>
              <span className={cx('n s14 sz', !on && 't2')}>{sizeText(l.log.size)}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function useLogs() {
  const [found, setFound] = useState<{ groups: LogGroup[]; paths: ReadonlyMap<string, string>; root: string }>({ groups: [], paths: new Map(), root: '' })
  const [state, setState] = useState<'loading' | 'done' | 'failed'>('loading')
  const latest = useRef(0)
  const scan = useCallback(() => {
    const mine = ++latest.current
    setState((s) => (s === 'done' ? s : 'loading'))
    Promise.all([services.call('logs.tlogs', {}), desktop.call('app.info', {})]).then(([files, { logDir }]) => {
      if (mine !== latest.current) return
      const all = files.map((f) => ({ relativePath: relativeTo(logDir, f.path), size: f.size, modified: f.modified, path: f.path }))
      setFound({ groups: buildLogIndex(all), paths: new Map(all.map((f) => [f.relativePath, f.path])), root: logDir })
      setState('done')
    }).catch((e: unknown) => {
      if (mine !== latest.current) return
      console.error('The log folder could not be read', e)
      setState('failed')
    })
  }, [])
  useEffect(scan, [scan])
  return { ...found, state, scan }
}
