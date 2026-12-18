import { useRef } from 'react'
import type { MapProvider } from '@tpn/core/api/services.ts'
import { Button, Select, showError } from '../components/index.ts'
import { useSetting } from '../stores/index.ts'
import { needsSetup, setUpMap } from '../windows/maps/setup.tsx'
import { pickProvider, useProviders } from './MapView.tsx'

const hint = (p: MapProvider) => (p.terms === 'restricted' ? 'restricted' : p.terms === 'user' ? (p.configured ? 'your server' : 'set up…') : undefined)

/** The map shown on FLY and PLAN: TP's map type box. One that needs an address or a key asks for it first. */
export function ProviderPicker({ width = 190, note = true, label = 'Map type' }: { width?: number | string; note?: boolean; label?: string }) {
  const providers = useProviders()
  const [type, setType] = useSetting('MapType', '')
  const asking = useRef(false)
  const shown = pickProvider(providers, type)
  const choose = async (id: string) => {
    const p = providers.find((q) => q.id === id)
    if (!p || asking.current) return
    asking.current = true
    try {
      if (p.configured !== false || (await setUpMap(p.id))) setType(id)
    } catch (e) {
      void showError('Map', e)
    } finally {
      asking.current = false
    }
  }
  return (
    <div className="col g6" style={{ minWidth: 0 }}>
      <div className="fx g6">
        <Select label={label} value={shown?.id} onChange={(id) => void choose(id)} width={width} options={providers.map((p) => ({ value: p.id, label: p.name, hint: hint(p) }))} />
        {shown && needsSetup(shown.id) && <Button size="small" onClick={() => void setUpMap(shown.id).catch((e: unknown) => showError('Map', e))}>Set Up…</Button>}
      </div>
      {note && <RestrictedNote />}
    </div>
  )
}
/** Under the map type box, or on a line of its own where the box shares its row with a label. */
export function RestrictedNote() {
  const [type] = useSetting('MapType', '')
  const shown = pickProvider(useProviders(), type)
  return shown?.terms === 'restricted' ? <p className="s12 yl">This map’s terms limit using its tiles directly, or do not clearly allow it.</p> : null
}
