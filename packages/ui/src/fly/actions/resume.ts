import type { CommandResult, LinkEvents, linkMethods, Progress, VehicleKey } from '@tgcs/core/api/link.ts'
import { MAV_CMD, MAV_FRAME } from '@tgcs/core/mavlink/generated/enums.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import type { Client } from '@tgcs/core/rpc/index.ts'

const commandIndex = (item: MissionItem) => Math.trunc(item.p1)
/** Whether an item before the waypoint goes along: home, the takeoff, and what is set on the way (DO and CONDITION commands). */
function kept(item: MissionItem, seq: number, from: number): boolean {
  if (seq === 0 || seq >= from) return true
  if (item.command !== MAV_CMD.TAKEOFF && item.command < MAV_CMD.LAST) return false
  // at the start of what is left, a jump would leave it again at once
  if (item.command === MAV_CMD.DO_JUMP) return false
  return item.command <= MAV_CMD.DO_LAST
}
/**
 * The mission from waypoint `from` on, home first, to write to the vehicle. Jumps are numbered again, as what they lead to has
 * moved; one that leads to what was left out leads to where the mission is resumed. TP FlightData.BUT_resumemis_Click.
 */
export function resumeItems(items: readonly MissionItem[], from: number): MissionItem[] {
  const moved = new Map<number, number>()
  const left = items.filter((item, seq) => {
    if (!kept(item, seq, from)) return false
    moved.set(seq, moved.size)
    return true
  })
  return left.map((item) => (item.command === MAV_CMD.DO_JUMP ? { ...item, p1: moved.get(commandIndex(item)) ?? moved.get(from) ?? commandIndex(item) } : item))
}
const aboveSeaLevel = new Set<number>([MAV_FRAME.GLOBAL, MAV_FRAME.GLOBAL_INT])
/** The height above home to take off to, in meters: the waypoint's. Home's own is above sea level. */
export function takeoffAlt(items: readonly MissionItem[], from: number): number {
  const item = items[from]
  if (!item) return 0
  return aboveSeaLevel.has(item.frame) ? item.alt - (items[0]?.alt ?? 0) : item.alt
}
/** What "Resume mission at waypoint#" starts with: the last one flown in Auto. */
export const startWaypoint = (lastAuto: number | undefined): number => (lastAuto === undefined || lastAuto < 1 ? 1 : lastAuto)
/** Why a mission of `count` items, with home, can't be resumed there. */
export const badWaypoint = (text: string, count?: number): string | undefined =>
  (!/^\s*\d+\s*$/.test(text) || Number(text) < 1 ? 'This must be a waypoint\'s number, from 1' : count !== undefined && Number(text) >= count ? `The vehicle's mission ends at waypoint ${count - 1}` : undefined)

/** What resuming does on the vehicle; each sends once. */
export interface ResumeSteps {
  read(): Promise<readonly MissionItem[]>
  write(items: MissionItem[]): Promise<void>
  setCurrent(seq: number): Promise<CommandResult>
  setMode(mode: string): Promise<CommandResult>
  arm(): Promise<CommandResult>
  takeoff(alt: number): Promise<CommandResult>
  state(): { mode: string; armed: boolean; alt: number }
  wait(ms: number): Promise<void>
  /** throws once it is canceled */
  check(): void
  told(step: string): void
}
/** The steps on a vehicle of the link host. Aborting `signal` ends what is under way. */
export const stepsOn = (link: Client<typeof linkMethods, LinkEvents>, vehicle: VehicleKey, o: { signal: AbortSignal; state: ResumeSteps['state']; told(step: string): void; onProgress(p: Progress): void }): ResumeSteps => ({
  read: () => link.call('mission.read', { vehicle, type: 0 }, o),
  write: (items) => link.call('mission.write', { vehicle, type: 0, items }, o),
  setCurrent: (seq) => link.call('vehicle.setWPCurrent', { vehicle, seq }),
  setMode: (mode) => link.call('vehicle.setMode', { vehicle, mode }),
  arm: () => link.call('vehicle.arm', { vehicle, arm: true, force: false }),
  takeoff: (alt) => link.call('vehicle.command', { vehicle, command: MAV_CMD.TAKEOFF, params: [0, 0, 0, 0, 0, 0, alt], requireAck: true }),
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  check: () => o.signal.throwIfAborted(),
  state: o.state, told: o.told,
})
/** seconds TP gives each */
const MODE = 30, ARM = 30
/** seconds a copter may go without climbing */
const CLIMB = 40

async function must(what: string, command: Promise<CommandResult>): Promise<void> {
  const r = await command
  if (r.outcome === 'rejected') throw new Error(`${what}: the vehicle refused it (${r.text})`)
  if (r.outcome === 'timeout') throw new Error(`${what}: the vehicle did not answer`)
}
async function until(s: ResumeSteps, seconds: number, what: string, done: () => boolean): Promise<void> {
  for (let i = 0; !done(); i++) {
    if (i >= seconds * 4) throw new Error(`${what}: no sign of it from the vehicle after ${seconds} s`)
    await s.wait(250)
    s.check()
  }
}
/**
 * Resume Mission: writes what is left of the mission, and has the vehicle fly it; a copter arms and takes off first. Where TP
 * sends a step again every second until it is done, each is sent once here and waited for.
 */
export async function resumeMission(s: ResumeSteps, from: number, copter: boolean): Promise<void> {
  s.told('Reading the mission')
  const items = await s.read()
  const bad = badWaypoint(String(from), items.length)
  if (bad) throw new Error(bad)
  const alt = takeoffAlt(items, from)
  if (copter && !s.state().armed && alt <= 2) throw new Error(`Waypoint ${from} has no height to take off to. Take off first, or pick another waypoint.`)
  s.check()
  s.told('Writing what is left of it')
  await s.write(resumeItems(items, from))
  s.check()
  await must('Set Waypoint', s.setCurrent(1))
  const mode = async (name: string) => {
    const is = () => s.state().mode.toLowerCase() === name.toLowerCase()
    if (is()) return
    s.check()
    s.told(`Changing to ${name}`)
    await must(name, s.setMode(name))
    await until(s, MODE, name, is)
  }
  if (copter) {
    await mode('Guided')
    if (!s.state().armed) {
      s.check()
      s.told('Arming')
      await must('Arm', s.arm())
      await until(s, ARM, 'Arm', () => s.state().armed)
    }
    if (s.state().alt < alt - 2) {
      s.check()
      s.told(`Taking off to ${alt.toFixed(0)} m`)
      await must('Takeoff', s.takeoff(alt))
      let best = s.state().alt, still = 0
      while (s.state().alt < alt - 2) {
        await s.wait(250)
        s.check()
        const now = s.state().alt
        still = now > best + 0.5 ? 0 : still + 1
        if (still === 0) best = now
        if (still >= CLIMB * 4) throw new Error(`Takeoff: it has not climbed for ${CLIMB} s`)
      }
    }
  }
  await mode('Auto')
}
