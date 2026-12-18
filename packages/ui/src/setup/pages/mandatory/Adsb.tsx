/** TP ConfigADSB.cs and its Layout. */
import { useEffect, useRef, useState } from 'react'
import { Button, Card, Field, showError } from '../../../components/index.ts'
import { ParamControl, ParamNumber, useMeta } from '../../../params/index.ts'
import { link, useParams, useSelectedKey } from '../../../stores/index.ts'
import { About, ParamRow, Said, Setting, SetupPage } from './parts.tsx'

const enables = ['ADSB_TYPE', 'ADSB_ENABLE', 'AVD_ENABLE']
const receiver = ['ADSB_RF_SELECT', 'ADSB_RF_CAPABLE', 'ADSB_OPTIONS'], traffic = ['ADSB_LIST_RADIUS', 'ADSB_LIST_ALT', 'ADSB_LIST_MAX', 'ADSB_ICAO_SPECL', 'ADSB_LOG']
const aircraft = ['ADSB_ICAO_ID', 'ADSB_SQUAWK', 'ADSB_EMIT_TYPE', 'ADSB_LEN_WIDTH', 'ADSB_OFFSET_LAT', 'ADSB_OFFSET_LON']
const avoid = ['AVD_W_ACTION', 'AVD_W_DIST_XY', 'AVD_W_DIST_Z', 'AVD_W_TIME', 'AVD_F_ACTION', 'AVD_F_DIST_XY', 'AVD_F_DIST_Z', 'AVD_F_TIME', 'AVD_F_ALT_MIN', 'AVD_F_RCVRY', 'AVD_WCLR_XY', 'AVD_WCLR_Z', 'AVD_NMAC_XY', 'AVD_NMAC_Z', 'AVD_UAV_XY', 'AVD_UAV_Z',
  'AVD_GND_ALT', 'AVD_GND_SPD', 'AVD_GND_DEB', 'AVD_LOC_STALE_S', 'AVD_OBS_MAX']
const known = new Set([...enables, ...receiver, ...traffic, ...aircraft, ...avoid])

export default function Adsb() {
  const key = useSelectedKey() ?? '', params = useParams(), meta = useMeta()
  const on = (n: string) => (params.get(n)?.value ?? 0) > 0
  const adsbOn = on('ADSB_TYPE') || on('ADSB_ENABLE'), avoidOn = on('AVD_ENABLE')
  const lists = (g: string) => [...known].some((n) => !enables.includes(n) && n.startsWith(g) && params.has(n))
  const hidden = [...(adsbOn && !lists('ADSB_') ? [...receiver, ...traffic, ...aircraft] : []), ...(avoidOn && !lists('AVD_') ? avoid : [])].join()
  const [reading, setReading] = useState(false), asked = useRef('')
  // what is behind an enable isn't listed where it was off as the list was read; reading changes nothing
  useEffect(() => {
    if (!hidden || asked.current === key + hidden) return
    asked.current = key + hidden
    setReading(true)
    link.call('params.readNames', { vehicle: key, names: hidden.split(',') }).catch((e: unknown) => showError('ADSB', e)).finally(() => setReading(false))
  }, [key, hidden])
  const later = (group: string, isOn: boolean) => isOn && !lists(group) && <Said>{reading ? 'Reading its settings from the vehicle…' : 'Its settings come once the vehicle has restarted and is connected again.'}</Said>
  const rest = (group: string) => [...params.keys()].filter((n) => n.startsWith(group) && !known.has(n)).sort().map((n) => <ParamRow key={n} of={n} title={meta(n)?.humanName ?? n} />)
  const apart = (title: string, name: string, indent = false) => (params.has(`${name}_XY`) || params.has(`${name}_Z`)) && <Setting name={title} indent={indent}>
    {params.has(`${name}_XY`) && <ParamNumber name={`${name}_XY`} label={`${title}, across`} unit="m across" width={130} />}{params.has(`${name}_Z`) && <ParamNumber name={`${name}_Z`} label={`${title}, up or down`} unit="m up or down" width={150} />}
  </Setting>
  const adsb = params.has('ADSB_TYPE') || params.has('ADSB_ENABLE'), avoidance = params.has('AVD_ENABLE')
  return (
    <SetupPage title="ADSB">
      {!adsb && !avoidance && <About>This vehicle&apos;s firmware has no ADS-B.</About>}
      <div className="cards" style={{ '--least': '420px' } as React.CSSProperties}>
        {adsb && <Card title="Receiver or transponder">
          <ParamRow title="Type" of={['ADSB_TYPE', 'ADSB_ENABLE']} />
          {later('ADSB_', adsbOn)}
          {adsbOn && <><ParamRow title="Receive and send" of="ADSB_RF_SELECT" /><ParamRow title="What its radio can do" of="ADSB_RF_CAPABLE" /><ParamRow title="Options" of="ADSB_OPTIONS" />{rest('ADSB_')}</>}
        </Card>}
        {adsbOn && lists('ADSB_') && <Card title="Aircraft around">
          <ParamRow title="Farthest away" of="ADSB_LIST_RADIUS" /><ParamRow title="Highest above the vehicle" of="ADSB_LIST_ALT" /><ParamRow title="Most at a time" of="ADSB_LIST_MAX" /><ParamRow title="Always keep" of="ADSB_ICAO_SPECL" /><ParamRow title="Write to the log" of="ADSB_LOG" />
        </Card>}
        {avoidance && <Card title="Avoidance">
          <ParamRow title="Avoid other aircraft" of="AVD_ENABLE" tick />
          {later('AVD_', avoidOn)}
          {avoidOn && <>
            <ParamRow title="When one may come too near" of="AVD_W_ACTION" />{apart('Within', 'AVD_W_DIST', true)}<ParamRow title="In the next" of="AVD_W_TIME" indent />
            <ParamRow title="When one is about to" of="AVD_F_ACTION" />{apart('Within', 'AVD_F_DIST', true)}<ParamRow title="In the next" of="AVD_F_TIME" indent /><ParamRow title="Not below" of="AVD_F_ALT_MIN" indent /><ParamRow title="Afterwards" of="AVD_F_RCVRY" indent />
            {apart('Keep away from crewed aircraft', 'AVD_WCLR')}{apart('A near miss is within', 'AVD_NMAC', true)}{apart('Keep away from drones', 'AVD_UAV')}
            {(params.has('AVD_GND_ALT') || params.has('AVD_GND_SPD')) && <Setting name="Leave out parked ones">{params.has('AVD_GND_ALT') && <ParamNumber name="AVD_GND_ALT" label="Parked below" unit="m above home" width={150} />}{params.has('AVD_GND_SPD') && <ParamControl name="AVD_GND_SPD" label="Parked slower than" />}</Setting>}
            <ParamRow title="Until they are faster for" of="AVD_GND_DEB" indent /><ParamRow title="Leave out one that stands still for" of="AVD_LOC_STALE_S" /><ParamRow title="Most at a time" of="AVD_OBS_MAX" />{rest('AVD_')}
          </>}
        </Card>}
        {adsbOn && lists('ADSB_') && <Card title="This aircraft">
          <ParamRow title="ICAO address" of="ADSB_ICAO_ID" /><ParamRow title="Squawk code" of="ADSB_SQUAWK" unit="" /><ParamRow title="Kind of aircraft" of="ADSB_EMIT_TYPE" /><ParamRow title="Size" of="ADSB_LEN_WIDTH" />
          <ParamRow title="GPS antenna, from the middle" of="ADSB_OFFSET_LAT" /><ParamRow title="GPS antenna, from the nose" of="ADSB_OFFSET_LON" />
          <Transponder key={key} vehicle={key} />
        </Card>}
      </div>
    </SetupPage>
  )
}
/** Its flight ID and registration are the transponder's own. It is asked for them by a press; TP asks as the page opens. */
function Transponder({ vehicle }: { vehicle: string }) {
  const [ids, setIds] = useState<{ flightId?: string | undefined; registration?: string | undefined }>(), [busy, setBusy] = useState(''), [said, setSaid] = useState<Record<string, string>>({})
  const ask = async () => {
    setBusy('ask')
    try {
      const t = await link.call('transponder.ask', { vehicle })
      setIds(t)
      setSaid(t.flightId === undefined && t.registration === undefined ? { ask: "The transponder hasn't answered." } : {})
    } catch (e) { void showError('ADSB', e) }
    setBusy('')
  }
  const heard = ids?.flightId !== undefined || ids?.registration !== undefined
  const save = async (what: 'flightId' | 'registration') => {
    // as they are sent over the air: eight letters, digits or spaces
    const id = (ids?.[what] ?? '').toUpperCase().replaceAll(/[^A-Z0-9 ]/g, '').slice(0, 8).trim()
    setBusy(what)
    setSaid({ [what]: 'Saving…' })
    try {
      const { has } = await link.call('transponder.save', { vehicle, what, id })
      setIds((i) => ({ ...i, [what]: has ?? id }))
      setSaid({ [what]: has === undefined ? "The transponder didn't say it has it." : has === id ? 'Saved in the transponder.' : 'The transponder kept the one it had.' })
    } catch (e) { setSaid({}); void showError('ADSB', e) }
    setBusy('')
  }
  const own = (title: string, what: 'flightId' | 'registration') => <Setting name={title} hint={said[what]}>
    <Field aria-label={title} value={ids?.[what] ?? ''} maxLength={8} disabled={!heard || busy !== ''} width={120} onChange={(text) => setIds((i) => ({ ...i, [what]: text }))} />
    <Button disabled={!heard || busy !== ''} onClick={() => void save(what)}>Save</Button>
  </Setting>
  return <>
    <Setting name="The transponder's own" hint={said['ask']}><Button busy={busy === 'ask'} onClick={() => void ask()}>Read from the transponder</Button></Setting>
    {own('Flight ID', 'flightId')}{own('Registration', 'registration')}
  </>
}
