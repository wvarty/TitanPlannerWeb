/** By the maintainer: a first flight without a vehicle. A simulated plane in Auto with a mission, that waits for the person to arm it. */
import './demo.css'
import { useLayoutEffect, useRef } from 'react'
import { create } from 'zustand'
import { cameraDefaults } from '@tgcs/core/api/services-camera.ts'
import { track } from '../analytics/track.ts'
import { ConfirmDialog } from '../components/index.ts'
import { ask, showError } from '../components/dialogs.tsx'
import { showLayer } from '../components/layer.ts'
import { useT } from '../components/text.ts'
import { navigate } from '../shell/navigation.ts'
import { link, services } from '../stores/clients.ts'
import { readField, useField, useSelectedVehicle, useVehicles } from '../stores/vehicles.ts'
import { demoHome, withHome } from './demo.ts'
import { radioAtStart } from './RadioCard.tsx'
import { simulated, startVehicle } from './run.ts'

/** the vehicle that is to be armed */
const useDemo = create<{ vehicle?: string | undefined }>(() => ({}))

/** ArduPilot makes room for a mission at the end of its start, and refuses one before that as too long (Plane system.cpp, mission.init): its first mode comes after. */
async function started(vehicle: string): Promise<void> {
  for (const until = Date.now() + 60_000; Date.now() < until; await wait(250)) {
    if (!useVehicles.getState().vehicles[vehicle]) throw new Error('The simulator was disconnected')
    if (!/^(|unknown|initiali[sz]ing)$/i.test(readField<string>('mode', vehicle) ?? '')) return
  }
  throw new Error('The simulated plane did not finish starting')
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const inAuto = (vehicle: string): boolean => readField<string>('mode', vehicle)?.toLowerCase() === 'auto'
/** The plane goes by its transmitter's mode switch once, soon after its start, and leaves Auto for it: Auto is set until it stays. */
async function stayInAuto(vehicle: string): Promise<void> {
  let said = ''
  for (let i = 0; i < 10; i++) {
    said = (await link.call('vehicle.setMode', { vehicle, mode: 'Auto' })).text
    for (let k = 0; k < 12 && !inAuto(vehicle); k++) await wait(250)
    let stays = inAuto(vehicle)
    for (let k = 0; k < 16 && stays; k++) {
      await wait(250)
      stays = inAuto(vehicle)
    }
    if (stays) return
    if (!useVehicles.getState().vehicles[vehicle]) throw new Error('The simulator was disconnected')
  }
  throw new Error(`The simulated plane did not stay in Auto\n${said}`)
}

async function flyDemo(): Promise<void> {
  track('demo_flight_started')
  useDemo.setState({ vehicle: undefined })
  // it shows how the download and the start go; the plane's own screen follows once it runs
  navigate('sitl')
  await startVehicle('Demo Flight', {
    vehicle: 'plane', model: '', home: demoHome, folder: 'demo', wipe: true, speedup: 1, extra: '', release: 'OFFICIAL', wind: { speed: 0, direction: 0, turbulence: 0 },
    logging: false, camera: { on: false, ...cameraDefaults }, radio: radioAtStart(),
  })
  const vehicle = simulated().flatMap((l) => l.vehicles)[0]
  // it did not start, or was canceled, and that was said
  if (vehicle === undefined) return
  try {
    await started(vehicle)
    const alt = await services.call('sitl.homeAltitude', demoHome)
    await link.call('plan.write', { vehicle, type: 0, items: withHome(alt), method: 'Standard' })
    await stayInAuto(vehicle)
    useDemo.setState({ vehicle })
  } catch (e) {
    await showError('Demo Flight', e)
  }
}
const welcome = `Looks like it's your first time here. TitanGCS looks much better with live data, so we suggest trying it with SITL running to see it at its best.

SITL used to be a pain to set up, so instead we've preloaded a working setup for you: a simulated plane with a mission loaded, ready to arm. It starts with a single click below.

Want to try it out?`
/** What a first start says, by the maintainer. */
export async function offerDemo(): Promise<void> {
  const fly = await ask<boolean>((done) => (
    <ConfirmDialog title="Welcome to TitanGCS" action="Try It Out" cancel="Not Now" onAnswer={done} text={welcome} />
  ))
  if (fly) void flyDemo()
}

/** Beside the top bar's Disarmed, until the demo's plane is armed. */
export function ArmHint() {
  const { vehicle } = useDemo(), selected = useSelectedVehicle()
  return vehicle !== undefined && selected?.key === vehicle ? <Hint key={vehicle} vehicle={vehicle} /> : null
}
function Hint({ vehicle }: { vehicle: string }) {
  const t = useT(), el = useRef<HTMLDivElement>(null)
  const auto = useField('mode', '', vehicle).toLowerCase() === 'auto', armed = useField('armed', false, vehicle), ready = useField('prearmstatus', false, vehicle)
  useLayoutEffect(() => {
    if (armed) return useDemo.setState({ vehicle: undefined })
    const box = el.current!
    // the bar moves with what is in it and with the window
    const put = () => {
      const chip = document.querySelector('[data-coach="arm"]')?.getBoundingClientRect()
      box.style.visibility = chip ? '' : 'hidden'
      if (!chip) return
      box.style.left = `${chip.left}px`
      box.style.top = `${chip.bottom + 10}px`
      box.style.setProperty('--at', `${chip.width / 2}px`)
    }
    showLayer(box)
    put()
    const timer = setInterval(put, 200)
    return () => clearInterval(timer)
  }, [armed])
  if (armed) return null
  // in another mode it would not take off
  return <div className="coach" role="status" hidden={!auto} popover="manual" ref={el}>{t(ready ? 'Click here to arm and takeoff' : 'Waiting for GPS and the pre-arm checks')}</div>
}
