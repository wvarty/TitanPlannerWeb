import { useState } from 'react'
import { Field, VirtualTable } from '../../../components/index.ts'
import { useSettingsFrom } from '../../../stores/index.ts'

/** TP ConfigPlannerAdv.cs: what is kept, to look at. The password's hash stays out of sight. */
export default function AllSettings() {
  const [find, setFind] = useState('')
  const all = useSettingsFrom('')
  const rows = Object.entries(all).map(([key, value]) => ({ key, value: key === 'password' ? '(hidden)' : value }))
    .filter((r) => `${r.key} ${r.value}`.toLowerCase().includes(find.trim().toLowerCase())).sort((a, b) => a.key.localeCompare(b.key))
  return (
    <div className="col g8" style={{ height: 460, padding: 12 }}>
      <Field aria-label="Find a setting" icon="search" placeholder="Find a setting" value={find} onChange={setFind} />
      <VirtualTable label="All settings" rows={rows} rowKey={(r) => r.key} empty="No settings"
        columns={[{ id: 'key', header: 'Key', width: 250, render: (r) => <span data-tip={r.key} className="el">{r.key}</span>, sort: (r) => r.key }, { id: 'value', header: 'Value', width: 200, grow: true, render: (r) => <span data-tip={r.value.slice(0, 300)} className="el">{r.value.slice(0, 300)}</span>, sort: (r) => r.value }]} />
    </div>
  )
}
