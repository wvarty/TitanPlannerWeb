import './maps.css'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { OfflineArea, OfflineAreaStats, OfflinePreview } from '@tgcs/core/api/services.ts'
import { Button, cx, Dialog, EmptyState, KeyValue, ProgressBar, prompt, Row, showError, showMessage } from '../../components/index.ts'
import { ask } from '../../components/dialogs.tsx'
import { reloadMap, showAreaOnMap, useMapArea } from '../../map/area.ts'
import { useProviders } from '../../map/MapView.tsx'
import { tileUrl } from '../../stores/browser.ts'
import { desktop, readSetting, services, writeSetting } from '../../stores/index.ts'
import { downloadArea } from './DownloadArea.tsx'
import { withProgress } from './progress.tsx'
import { coverage, day, formatSize, importText, packName, packText, percent, plural, sizeText, spaced, whole } from './text.ts'

const PACK = [{ name: 'Offline map pack', extensions: ['mappack'] }, { name: 'All files', extensions: ['*'] }]
const SIDE = 4
const wide = { map: { width: 130 }, zoom: { width: 52 }, tiles: { width: 150, textAlign: 'right' }, size: { width: 76, textAlign: 'right' } } as const
const last = (path: string): string => path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')))

/** Every map area on this computer, with what there is of it. TP OfflineMapsForm.cs */
export default function OfflineMaps() {
  const providers = useProviders()
  const [areas, setAreas] = useState<readonly OfflineArea[]>()
  const [stats, setStats] = useState<Readonly<Record<string, OfflineAreaStats>>>({})
  const [cache, setCache] = useState<{ bytes: number; tiles: number }>()
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [round, setRound] = useState(0)
  const anchor = useRef<string>(undefined)
  const list = useRef<HTMLDivElement>(null)
  const recount = useCallback(() => setRound((n) => n + 1), [])
  // the area picked or shown for it goes with the window (Alt and a click still drops it with the window open)
  useEffect(() => () => useMapArea.setState({ selected: undefined }), [])

  useEffect(() => {
    let gone = false
    const take = (found: readonly OfflineArea[]) => {
      if (gone) return
      setAreas(found)
      setChosen((was) => {
        const kept = found.filter((a) => was.has(a.id)).map((a) => a.id)
        return new Set(kept.length ? kept : found.slice(0, 1).map((a) => a.id))
      })
    }
    const off = services.on('offlineAreas', (a) => {
      take(a)
      recount()
    })
    services.call('offline.areas', {}).then(take, (e: unknown) => void showError('Offline Maps', e))
    return () => {
      gone = true
      off()
    }
  }, [recount])
  // counting walks the disk: one area after the other, and the list is there meanwhile
  useEffect(() => {
    if (!areas) return
    let gone = false
    void (async () => {
      for (const a of areas) {
        const s = await services.call('offline.stats', { id: a.id }).catch(() => undefined)
        if (gone) return
        if (s) setStats((all) => ({ ...all, [a.id]: s }))
      }
      const size = await services.call('tiles.cacheSize', {}).catch(() => undefined)
      if (!gone) setCache(size)
    })()
    return () => { gone = true }
  }, [areas, round])

  if (!areas) return null
  const picked = areas.filter((a) => chosen.has(a.id))
  const one = picked.length === 1 ? picked[0] : undefined
  const known = (a: OfflineArea) => providers.length === 0 || providers.some((p) => p.id === a.provider || p.layers?.includes(a.provider))
  const guard = (work: () => Promise<unknown>) => () => void work().catch((e: unknown) => showError('Offline Maps', e))

  const rename = guard(async () => {
    if (!one) return
    const name = await prompt({ title: 'Rename area', label: 'Name:', value: one.name, action: 'Rename', check: (t) => (t.trim() ? undefined : 'Enter a name') })
    if (name) await services.call('offline.rename', { id: one.id, name: name.trim() })
  })
  const save = guard(async () => {
    if (!picked.length) return
    const folder = readSetting('OfflineMapsLastDir', '')
    const file = await desktop.call('file.choosePath', { title: 'Export offline maps', filters: PACK, directory: false, save: packName(picked.map((a) => a.name)), ...(folder && { folder }) })
    if (!file) return
    writeSetting('OfflineMapsLastDir', last(file))
    const r = await withProgress('Exporting offline maps', (w) => services.call('offline.export', { ids: picked.map((a) => a.id), file }, w))
    if (!r.cancelled) await showMessage('Offline Maps', `Exported ${plural(picked.length, 'area')} to\n${file}\n(${plural(r.tiles, 'tile')}, ${formatSize(r.bytes)})`)
  })
  const load = guard(async () => {
    const folder = readSetting('OfflineMapsLastDir', '')
    const file = await desktop.call('file.choosePath', { title: 'Import offline maps', filters: PACK, directory: false, ...(folder && { folder }) })
    if (!file) return
    writeSetting('OfflineMapsLastDir', last(file))
    const info = await services.call('offline.inspect', { file }).catch((e: unknown) => {
      throw new Error(`This file is not a readable offline map pack.\n${e instanceof Error ? e.message : String(e)}`)
    })
    if (!info.tiles) return showMessage('Offline Maps', 'No map tiles were found in this file.')
    if (!(await question('Import offline maps', packText(info, providers), [['Import', true]]))) return
    const r = await withProgress('Importing offline maps', (w) => services.call('offline.import', { file, overwrite: false }, w))
    reloadMap()
    recount()
    await showMessage('Offline Maps', importText(r))
  })
  const remove = guard(async () => {
    if (!picked.length) return
    const counted = await Promise.all(picked.map((a) => services.call('offline.stats', { id: a.id })))
    const tiles = counted.reduce((n, s) => n + s.tiles, 0)
    const bytes = counted.reduce((n, s) => n + s.bytes, 0)
    const what = one ? `“${one.name}”` : `${picked.length} areas`
    const answer = await question('Delete', tiles
      ? `Remove ${what} from the offline maps list?\n\nTheir ${plural(tiles, 'cached tile')} (${formatSize(bytes)}) can stay: the map still uses them, they are just no longer listed here. Deleting them frees the space; tiles shared with an overlapping area go too.`
      : `Remove ${what} from the offline maps list?`,
    tiles ? [['Remove and Keep Tiles', 'list'], ['Delete Tiles Too', 'tiles', 'danger']] : [['Remove', 'list']])
    if (!answer) return
    await withProgress(answer === 'tiles' ? 'Deleting cached tiles' : 'Offline Maps', async (w) => {
      for (const a of picked) {
        if (w.signal.aborted) return
        await services.call('offline.remove', { id: a.id, tiles: answer === 'tiles' }, w)
      }
    })
    if (answer === 'tiles') reloadMap()
    recount()
  })

  const pick = (id: string, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    const from = areas.findIndex((a) => a.id === anchor.current)
    const to = areas.findIndex((a) => a.id === id)
    if (e.shiftKey && from >= 0) return setChosen(new Set(areas.slice(Math.min(from, to), Math.max(from, to) + 1).map((a) => a.id)))
    anchor.current = id
    if (!e.ctrlKey && !e.metaKey) return setChosen(new Set([id]))
    setChosen((was) => {
      const next = new Set(was)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }
  const keys = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (step) {
      const at = areas.findIndex((a) => a.id === (anchor.current ?? picked[0]?.id))
      const to = areas[Math.min(areas.length - 1, Math.max(0, at + step))]
      if (to) {
        pick(to.id, { ctrlKey: false, metaKey: false, shiftKey: false })
        list.current?.querySelector(`[data-id="${to.id}"]`)?.scrollIntoView({ block: 'nearest' })
      }
    } else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) setChosen(new Set(areas.map((a) => a.id)))
    else if (e.key === 'Delete' || e.key === 'Backspace') remove()
    else if (e.key === 'Enter' && one) showAreaOnMap(one.area)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <div className="col g12 offline-maps">
      {areas.length === 0
        ? <EmptyState icon="layers" title="No offline map areas yet">Click Download… while online, or Import… a .mappack file.</EmptyState>
        : (
          <div ref={list} className="areas" role="grid" aria-label="Offline map areas" aria-multiselectable tabIndex={0} onKeyDown={keys}>
            <div className="fx g12 cap head" role="row">
              {([['Name', undefined], ['Map', wide.map], ['Zoom', wide.zoom], ['Tiles', wide.tiles], ['Size', wide.size]] as const).map(([n, style]) =>
                <span key={n} role="columnheader" className={cx(!style && 'grow')} style={style}>{n}</span>)}
            </div>
            {areas.map((a) => {
              const s = stats[a.id]
              const share = s && coverage(s)
              return (
                <Row key={a.id} data-id={a.id} role="row" aria-selected={chosen.has(a.id)} selected={chosen.has(a.id)} height={36} className={cx('g12', !known(a) && 't3')}
                  title={known(a) ? undefined : 'No map source with this name exists on this computer, so these tiles cannot be shown.'}
                  onClick={(e) => pick(a.id, e)} onDoubleClick={() => showAreaOnMap(a.area)}>
                  <span className="b grow el" role="gridcell">{a.name}</span>
                  <span className="t2 el" role="gridcell" style={wide.map} title={a.provider}>{a.provider}</span>
                  <span className="n s14" role="gridcell" style={wide.zoom}>{a.minZoom}-{a.maxZoom}</span>
                  <span className="n s14 nw" role="gridcell" style={wide.tiles}>{s && share !== undefined
                    ? <>{spaced(s.tiles)} / {spaced(s.expected)} <span className={cx('s12', whole(share) ? 'gn' : 'yl')}>{percent(share)}</span></> : 'counting…'}</span>
                  <span className="n s14 nw" role="gridcell" style={wide.size}>{s ? formatSize(s.bytes) : ''}</span>
                </Row>
              )
            })}
          </div>
        )}
      <div className="fx g12" style={{ alignItems: 'stretch' }}>
        <Preview key={`${one?.id ?? picked.length}/${round}`} area={one} known={one ? known(one) : true} text={picked.length > 1 ? 'Export and Delete act on all selected areas' : 'Select an area to preview it'} />
        {one ? <Facts area={one} stats={stats[one.id]} /> : <span className="t2">{picked.length > 1 ? `${picked.length} areas selected` : 'No area selected'}</span>}
      </div>
      <div className="fx g6 wrap">
        <Button size="small" variant="primary" title="Download the area shown on the map, or the area selected with Alt and a drag" onClick={() => void downloadArea()}>Download…</Button>
        <Button size="small" disabled={!one} title="Outline the selected area on the map and zoom to it" onClick={() => { if (one) showAreaOnMap(one.area) }}>Show on Map</Button>
        <Button size="small" disabled={!one} title="Rename the selected area" onClick={rename}>Rename</Button>
        <Button size="small" disabled={!picked.length} title="Save the selected areas and their tiles to a .mappack file" onClick={save}>Export…</Button>
        <Button size="small" title="Load areas and tiles from a .mappack file into this computer’s map cache" onClick={load}>Import…</Button>
        <Button size="small" variant="danger-text" disabled={!picked.length} title="Remove the selected areas from the list, optionally deleting their tiles" onClick={remove}>Delete</Button>
        <Button size="small" title="Recount tiles on disk and redraw previews" onClick={() => {
          setStats({})
          setCache(undefined)
          recount()
        }}>Refresh</Button>
        <Button size="small" title="Open the tile cache folder" onClick={guard(() => desktop.call('shell.openDataFolder', { folder: 'tiles' }))}>Open Folder</Button>
      </div>
      <p className="s12 t2" aria-live="polite">{cache ? `${plural(areas.length, 'area')}  ·  the whole tile cache holds ${plural(cache.tiles, 'tile')}, ${formatSize(cache.bytes)}` : `${plural(areas.length, 'area')}  ·  counting tiles…`}</p>
      <p className="s12 t2">Hold Alt and drag on the map to pick an exact area.</p>
    </div>
  )
}

function question<T>(title: string, text: string, answers: readonly (readonly [string, T, 'danger'?])[]): Promise<T | null> {
  return ask<T | null>((done) => (
    <Dialog title={title} width={520} onClose={() => done(null)} footer={<>
      {answers.map(([label, value, danger], i) => <Button key={label} variant={danger ?? (i === 0 ? 'primary' : 'default')} onClick={() => done(value)}>{label}</Button>)}
      <Button onClick={() => done(null)}>Cancel</Button>
    </>}><p style={{ whiteSpace: 'pre-wrap' }}>{text}</p></Dialog>
  ))
}

function Facts({ area, stats }: { area: OfflineArea; stats: OfflineAreaStats | undefined }) {
  const share = stats && coverage(stats)
  return (
    <div className="col grow" style={{ justifyContent: 'space-between', minWidth: 0 }}>
      <KeyValue name="Size"><span className="n s14">{sizeText(area.area)}</span></KeyValue>
      <KeyValue name="On disk"><span className="n s14">{stats ? formatSize(stats.bytes) : 'counting…'}</span></KeyValue>
      <KeyValue name="Added"><span className="n s14">{day(area.created, true)}</span></KeyValue>
      <KeyValue name="From"><span className="el">{area.source}</span></KeyValue>
      <div className="fx g8">
        <span className="t2">Coverage</span>
        <div className="grow"><ProgressBar label="Coverage" value={share === undefined ? 0 : share * 100} tone={share !== undefined && whole(share) ? 'good' : 'caution'} /></div>
        <span className={cx('n s14', share !== undefined && (whole(share) ? 'gn' : 'yl'))}>{share === undefined ? '' : percent(share)}</span>
      </div>
    </div>
  )
}

/** The tiles that are on disk, and hatching for those that aren't. TP OfflineMapPack.RenderPreview */
function Preview({ area, known, text }: { area: OfflineArea | undefined; known: boolean; text: string }) {
  const [p, setP] = useState<OfflinePreview | null | 'failed'>()
  const id = area?.id
  useEffect(() => {
    if (!id) return
    let gone = false
    services.call('offline.preview', { id, maxTilesPerSide: SIDE }).then((r) => { if (!gone) setP(r) }, () => { if (!gone) setP('failed') })
    return () => { gone = true }
  }, [id])
  const drawn = p && p !== 'failed' ? p : undefined
  const caption = !area ? text : !known ? 'Preview unavailable: map source not installed' : p === undefined ? 'Rendering preview…' : !drawn ? 'Preview unavailable'
    : drawn.present.length === 0 ? 'No tiles on disk for this area yet' : `${drawn.partial ? 'Center of the area at zoom' : 'Zoom'} ${drawn.zoom}  ·  hatching = tile not downloaded`
  const columns = drawn ? drawn.x2 - drawn.x1 + 1 : 1
  const rows = drawn ? drawn.y2 - drawn.y1 + 1 : 1
  return (
    <div className="col g4" style={{ width: 170, flex: 'none' }}>
      <div className="preview" role="img" aria-label={caption}>
        {drawn && drawn.present.length > 0 && (
          <div style={{ gridTemplateColumns: `repeat(${columns}, 1fr)`, aspectRatio: `${columns} / ${rows}`, ...(columns >= rows ? { width: '100%' } : { height: '100%' }) }}>
            {Array.from({ length: columns * rows }, (_, i) => {
              const x = drawn.x1 + (i % columns)
              const y = drawn.y1 + Math.floor(i / columns)
              const here = drawn.present.filter(([, px, py]) => px === x && py === y)
              return <i key={i} className={cx(here.length < drawn.layers.length && 'gap')}>
                {here.map(([l]) => <img key={l} alt="" draggable={false} src={tileUrl(drawn.layers[l]!, drawn.zoom, x, y)} />)}
              </i>
            })}
          </div>
        )}
      </div>
      <span className="cap">{caption}</span>
    </div>
  )
}
