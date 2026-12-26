/** Where a radio or module is plugged in: a port of this computer with its speed, an address, or the vehicle. */
import { useEffect, useState } from 'react'
import type { SerialPortInfo, TransportSpec } from '@tgcs/core/api/link.ts'
import type { PortWay } from '@tgcs/core/api/sik.ts'
import { AllowPort } from '../../../connection/AllowPort.tsx'
import { Field, Select } from '../../../components/index.ts'
import { inBrowser } from '../../../stores/browser.ts'
import { link, useSelectedVehicle, useSetting } from '../../../stores/index.ts'

const BAUDS = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600]
const TCP = 'tcp', VEHICLE = 'vehicle'
export function usePorts(): SerialPortInfo[] {
  const [ports, setPorts] = useState<SerialPortInfo[]>([])
  useEffect(() => {
    const look = () => void link.call('ports.list', {}).then(setPorts, () => undefined)
    look()
    const t = setInterval(look, 2000)
    return () => clearInterval(t)
  }, [])
  return ports
}
/** What to open, or why it can't be yet. `name` keeps the choice of each page. */
export function usePortWay(name: string, vehicleText?: string) {
  const vehicle = useSelectedVehicle(), ports = usePorts()
  const [port, setPort] = useSetting(`${name}_port`, ''), [baud, setBaud] = useSetting(`${name}_baud`, 57600), [address, setAddress] = useSetting(`${name}_address`, '')
  const options = [...(vehicleText && vehicle ? [{ value: VEHICLE, label: vehicleText }] : []), ...ports.map((p) => ({ value: p.path, label: p.description || p.path })), ...(inBrowser ? [] : [{ value: TCP, label: 'A TCP address' }])]
  const there = options.some((o) => o.value === port)
  const at = /^([^:\s]+):(\d+)$/.exec(address.trim())
  const transport: TransportSpec | undefined = port === TCP ? (at ? { kind: 'tcp', host: at[1]!, port: Number(at[2]) } : undefined) : { kind: 'serial', path: port, baud }
  const way: PortWay | undefined = !there ? undefined : port === VEHICLE ? { kind: 'vehicle', vehicle: vehicle!.key } : transport && { kind: 'port', transport }
  const picker = (off: boolean) => <>
    <Select label="Port" width={230} disabled={off} value={there ? port : undefined} placeholder="Pick the port" options={options} onChange={setPort} /><AllowPort disabled={off} />
    {port === TCP ? <Field small width={190} aria-label="Address and port" placeholder="192.168.1.5:4001" value={address} disabled={off} onChange={setAddress} />
      : port !== VEHICLE && <Select label="Speed" width={110} disabled={off} value={baud} options={BAUDS.map((b) => ({ value: b, label: String(b) }))} onChange={setBaud} />}
  </>
  return { way, picker }
}
