import { useState } from 'react'
import { Chip } from '../components/Pill.tsx'
import { Popover } from '../components/Popover.tsx'
import { Icon } from '../theme/Icon.tsx'
import { useField } from '../stores/vehicles.ts'
import { navigate } from './navigation.ts'

/** GPS_FIX_TYPE: the chip's word, then TP's (GetFixTypeString). */
const fixes = [['No GPS', 'No GPS'], ['No Fix', 'No Fix'], ['2D', '2D Fix'], ['3D', '3D Fix'], ['DGPS', 'DGPS'], ['RTK Float', 'RTK Float'], ['RTK', 'RTK Fixed']] as const
const word = (fix: number) => fixes[fix]?.[0] ?? String(fix)
const words = (fix: number) => fixes[fix]?.[1] ?? String(fix)
const color = (fix: number) => (fix >= 3 ? 'gn' : fix === 2 ? 'yl' : 'rd')

export function GpsChip({ vehicle }: { vehicle: string }) {
  const [anchor, setAnchor] = useState<Element>()
  const fix = useField('gpsstatus', 0, vehicle)
  const fix2 = useField('gpsstatus2', 0, vehicle)
  const sats = useField('satcount', 0, vehicle)
  // TP colors by the better of the two
  const best = Math.max(fix, fix2)
  return (
    <>
      <Chip aria-label={`GPS: ${words(fix)}, ${sats} satellites`} aria-haspopup="dialog" aria-expanded={anchor !== undefined} style={{ gap: 6, padding: '0 9px' }} onClick={(e) => setAnchor(anchor ? undefined : e.currentTarget)}>
        <Icon name="sat" size={18} />
        <span className={`bb ${color(best)}`}>{word(fix)}</span>
        <span className="n s14">{sats}</span>
      </Chip>
      {anchor && <GpsDetails vehicle={vehicle} anchor={anchor} onClose={() => setAnchor(undefined)} />}
    </>
  )
}

/** `inject`: with the way to SETUP's page, which is in the main window */
export function GpsDetails({ vehicle, anchor, inject = true, onClose }: { vehicle: string; anchor: Element; inject?: boolean; onClose(): void }) {
  const fix = useField('gpsstatus', 0, vehicle)
  const fix2 = useField('gpsstatus2', 0, vehicle)
  const sats = useField('satcount', 0, vehicle)
  const sats2 = useField('satcount2', 0, vehicle)
  const hdop = useField('gpshdop', 0, vehicle)
  const vdop = useField('gpsvdop', 0, vehicle)
  const course = useField('groundcourse', 0, vehicle)
  const big = (value: string, name: string, tone = '') => <div className="col"><span className={`n ${tone}`} style={{ fontSize: 28, fontWeight: 500, lineHeight: 1.1 }}>{value}</span><span className="cap">{name}</span></div>
  const line = (name: string, value: string) => <div className="mi fact">{name}<span className="grow" /><span className="n s12 t2">{value}</span></div>
  return (
    <Popover anchor={anchor} onClose={onClose} role="dialog" label="GPS" className="menu" style={{ width: 270 }}>
      <div className="fx g16" style={{ padding: '8px 10px 10px' }}>
        {big(String(sats), 'Satellites')}
        {big(hdop.toFixed(2), 'HDOP')}
        {big(word(fix), 'Fix', color(fix))}
      </div>
      {line('GPS 1', `${words(fix)}, ${sats}`)}
      {(sats2 > 0 || fix2 > 0) && line('GPS 2', `${words(fix2)}, ${sats2}`)}
      {line('VDOP', vdop.toFixed(2))}
      {line('Course', `${course.toFixed(1)}°`)}
      {inject && <>
        <div className="ms" />
        <button type="button" className="mi" onClick={() => {
          onClose()
          navigate('setup', 'rtk')
        }}>RTK/GPS Inject</button>
      </>}
    </Popover>
  )
}
