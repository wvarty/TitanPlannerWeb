import { useCallback, useEffect, useState } from 'react'
import { Button, confirm, showError, VirtualTable, type Column } from '../../components/index.ts'
import { reloadMap } from '../../map/area.ts'
import { services } from '../../stores/index.ts'
import { withProgress } from './progress.tsx'
import { formatSize, plural, spaced } from './text.ts'

interface CacheRow { provider: string; bytes: number; tiles: number; total?: true }
const TOTAL = 'Total'

/** What the map cache holds, by map. TP GMAPCache.cs */
export default function MapCache() {
  const [rows, setRows] = useState<CacheRow[]>()
  const [last, setLast] = useState('')
  const load = useCallback(async () => setRows((await services.call('tiles.cacheList', {})).sort((a, b) => b.bytes - a.bytes)), [])
  useEffect(() => { load().catch((e: unknown) => void showError('Map Cache', e)) }, [load])
  const clear = async (row: CacheRow, days: number) => {
    const all = row.total ? 'every map' : row.provider
    const sure = await confirm({
      title: 'Map Cache', text: days ? `Remove the tiles of ${all} that are older than ${days} days?` : `Remove all ${plural(row.tiles, 'tile')} of ${all} (${formatSize(row.bytes)})?\n\nOffline areas that use them will have gaps.`,
      action: 'Remove', danger: true,
    })
    if (!sure) return
    try {
      const removed = await withProgress('Removing tiles', async (w) => {
        let n = 0
        for (const r of row.total ? rows ?? [] : [row]) {
          if (w.signal.aborted) break
          n += (await services.call('tiles.cacheClear', { provider: r.provider, olderThanDays: days }, w)).removed
        }
        return n
      })
      setLast(`Removed ${plural(removed, 'image')}`)
      reloadMap()
      await load()
    } catch (e) {
      await showError('Map Cache', e)
    }
  }
  if (!rows) return <p className="t2" aria-live="polite">Counting tiles…</p>
  const total: CacheRow = { provider: TOTAL, total: true, bytes: rows.reduce((n, r) => n + r.bytes, 0), tiles: rows.reduce((n, r) => n + r.tiles, 0) }
  const columns: Column<CacheRow>[] = [
    { id: 'name', header: 'Name', width: 180, grow: true, render: (r) => <span className={r.total ? 'b' : 'el'}>{r.provider}</span>, sort: (r) => r.provider },
    { id: 'size', header: 'Size', width: 84, align: 'right', render: (r) => <span className="n s14">{formatSize(r.bytes)}</span>, sort: (r) => r.bytes },
    { id: 'count', header: 'Count', width: 84, align: 'right', render: (r) => <span className="n s14">{spaced(r.tiles)}</span>, sort: (r) => r.tiles },
    { id: 'clear', header: '', width: 250, align: 'right', render: (r) => (
      <span className="fx g6" style={{ justifyContent: 'flex-end' }}>
        <Button size="small" disabled={!r.tiles} aria-label={`Remove 30+ days: ${r.provider}`} onClick={() => void clear(r, 30)}>Remove 30+ days</Button>
        <Button size="small" variant="danger-text" disabled={!r.tiles} aria-label={`Remove All: ${r.provider}`} onClick={() => void clear(r, 0)}>Remove All</Button>
      </span>
    ) },
  ]
  return (
    <div className="col g12">
      <div className="col" style={{ height: Math.min(420, 36 + 40 * (rows.length + 1) + 8) }}>
        <VirtualTable rows={[...rows, total]} columns={columns} rowKey={(r) => (r.total ? '' : r.provider)} rowHeight={40} label="Map cache" />
      </div>
      <p className="s12 t2" aria-live="polite">{last}</p>
    </div>
  )
}
