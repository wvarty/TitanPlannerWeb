import { create } from 'zustand'
import { Button, Checkbox, Labeled, NumberField } from '../../components/index.ts'
import { link, useSelectedVehicle, useSetting } from '../../stores/index.ts'
import { NoVehicle } from '../NoVehicle.tsx'

interface State { on: { port: number; clients: number; toGps: number; fromGps: number } | 'starting' | undefined; said: string }
const usePassthrough = create<State>(() => ({ on: undefined, said: '' }))
let stop: AbortController | undefined

/** Outlives its window, as TP's goes on until the tool is pressed again. */
async function start(vehicle: string, port: number, everywhere: boolean): Promise<void> {
  stop = new AbortController()
  const { signal } = stop
  usePassthrough.setState({ on: 'starting', said: '' })
  let said = `Stopped passing TCP port ${port} on to the GPS.`
  try {
    await link.call('passthrough.run', { vehicle, port, everywhere }, { signal, onProgress: (on) => usePassthrough.setState({ on }) })
  } catch (e) {
    if (!signal.aborted) said = e instanceof Error ? e.message : String(e)
  }
  usePassthrough.setState({ on: undefined, said })
}
/** Lets a GPS maker's program on this computer talk to the vehicle's GPS over the link. TP temp.cs "GPS Serial Passthrough". */
export default function GpsPassthrough() {
  const v = useSelectedVehicle()
  const { on, said } = usePassthrough()
  // ports below 1024 need an administrator on macOS and Linux
  const [port, setPort] = useSetting('gps_passthrough_port', navigator.userAgent.includes('Windows') ? 500 : 5000)
  const [everywhere, setEverywhere] = useSetting('gps_passthrough_everywhere', false)
  if (!v && !on) return <NoVehicle />
  return (
    <div className="col g12">
      <Labeled label="TCP port"><NumberField aria-label="TCP port" value={port} onChange={setPort} min={1} max={65535} step={1} decimals={0} width={130} disabled={on !== undefined} /></Labeled>
      <Checkbox checked={everywhere} onChange={setEverywhere} disabled={on !== undefined}>Other computers may connect</Checkbox>
      <p className="s12 t2" role="status" style={{ minHeight: 34 }}>
        {on === 'starting' ? 'Starting' : on ? `TCP port ${on.port} of this computer is passed on to the GPS. ${on.clients} connected, ${on.fromGps} bytes from the GPS, ${on.toGps} to it.` : said || 'Nothing is passed on.'}
      </p>
      <div>{on ? <Button variant="danger" onClick={() => stop?.abort()}>Stop</Button> : <Button variant="primary" onClick={() => void start(v!.key, port, everywhere)}>Start</Button>}</div>
    </div>
  )
}
