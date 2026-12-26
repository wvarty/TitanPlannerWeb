/** SETUP, Bluetooth Setup: an HC-05 or HC-06 on a USB adapter. TP ConfigHWBT.cs and its Layout. */
import { useState } from 'react'
import { bluetoothOrder } from '@tgcs/core/modules/bluetooth.ts'
import { Button, Card, Field, Select, showError, showMessage } from '../../../components/index.ts'
import { link, useSetting } from '../../../stores/index.ts'
import { SetupPage, Setting } from '../mandatory/parts.tsx'
import { usePorts } from '../sik/port.tsx'
import { working } from '../working.ts'

export default function Bluetooth() {
  const ports = usePorts()
  const [port, setPort] = useSetting('bluetooth_port', ''), [name, setName] = useState('ArduPilot'), [baud, setBaud] = useState(57600), [pin, setPin] = useState('1234')
  const there = ports.some((p) => p.path === port)
  const wrong = !there ? "Pick the module's port first." : !/^[ -~]{1,20}$/.test(name) ? 'The name has to be 1 to 20 letters and digits.' : !/^\d{4}$/.test(pin) ? 'The PIN has to be 4 digits.' : undefined
  const save = async () => {
    const found = await working('Bluetooth Setup', (o) => link.call('bluetooth.program', { path: port, name, baud, pin }, o), (p) => p.percent >= 0)
    if (found === undefined) return
    await (found ? showMessage('Bluetooth Setup', 'The module has its settings. Turn it off and on.') : showError('Bluetooth Setup', 'No module has answered. Check its wires, and that nothing is connected to it over Bluetooth.'))
  }
  return (
    <SetupPage title="Bluetooth Setup">
      <p className="t2">Sets up an HC-05 or HC-06 that is wired to a USB to serial adapter on this computer. It can take a minute to find it, as each speed is tried.</p>
      <Card title="Module">
        <Setting name="Port"><Select label="Port" width={230} value={there ? port : undefined} placeholder="Pick the port" options={ports.map((p) => ({ value: p.path, label: p.description || p.path }))} onChange={setPort} /></Setting>
        <Setting name="Name" hint="As phones and computers show it"><Field small width={230} aria-label="Name" maxLength={20} value={name} onChange={setName} /></Setting>
        <Setting name="Baud" hint="That of the port it goes to on the vehicle"><Select label="Baud" width={110} value={baud} options={[...bluetoothOrder].sort((a, b) => a - b).map((b) => ({ value: b, label: String(b) }))} onChange={setBaud} /></Setting>
        <Setting name="PIN" hint="Four digits, to pair with it"><Field small width={110} aria-label="PIN" maxLength={4} value={pin} onChange={setPin} /></Setting>
        <Setting name="Put them in the module" hint={wrong}><Button variant="primary" disabled={!!wrong} onClick={() => void save()}>Save Settings</Button></Setting>
      </Card>
    </SetupPage>
  )
}
