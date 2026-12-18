/** Reading and writing a camera's settings with PARAM_EXT: what is waited for, what is asked again. TP CameraSettingsSession.cs */
import type { MavMessageName, MavMessages } from '../mavlink/payload.ts'
import { formatValue, sameValue, type CameraDefinition, type CameraOption, type CameraValue } from './definition.ts'

const RETRY = 2000
const EXPIRES = 30_000
/** PARAM_ACK */
const ACCEPTED = 0
const IN_PROGRESS = 3
const ackName = ['ACCEPTED', 'VALUE_UNSUPPORTED', 'FAILED', 'IN_PROGRESS']

interface Read { deadline: number; attempts: number }
interface Write extends Read { value: CameraValue; expires: number; inProgress: boolean }
export type SessionSend = <N extends MavMessageName>(name: N, values: Partial<MavMessages[N]>) => void
/** one PARAM_EXT_VALUE or PARAM_EXT_ACK */
export interface ExtMessage { name: string; value: Uint8Array; type: number; ack?: number | undefined }

/** Times are in ms on any clock. */
export class CameraSettingsSession {
  readonly definition: CameraDefinition
  readonly values = new Map<string, CameraValue>()
  readonly errors = new Map<string, string>()
  status = 'Reading camera settings'
  readonly #to: { target_system: number; target_component: number }
  readonly #send: SessionSend
  readonly #reads = new Map<string, Read>()
  readonly #writes = new Map<string, Write>()
  /** settings whose last write failed: the reason stays after the value is read back */
  readonly #failed = new Set<string>()
  #nextBatch = -Infinity

  constructor(definition: CameraDefinition, system: number, component: number, send: SessionSend) {
    this.definition = definition
    this.#to = { target_system: system, target_component: component }
    this.#send = send
  }

  isPending(name: string): boolean { return this.#writes.has(name) }
  canEdit(name: string, controls: ReadonlyMap<string, readonly CameraOption[]> = this.definition.controls(this.values)): boolean {
    const p = this.definition.parameters.get(name)
    return p !== undefined && !p.readOnly && !this.isPending(name) && (this.values.has(name) || p.writeOnly) && controls.has(name)
  }
  requestAll(now: number): void {
    this.#reads.clear()
    this.errors.clear()
    this.#failed.clear()
    for (const p of this.definition.parameters.values()) if (!p.writeOnly) this.#reads.set(p.name, { deadline: now + RETRY, attempts: 1 })
    this.status = 'Reading camera settings'
    this.#send('PARAM_EXT_REQUEST_LIST', this.#to)
  }
  #read(name: string, now: number): void {
    const p = this.definition.parameters.get(name)
    if (p && !p.writeOnly && !this.#writes.has(name) && !this.#reads.has(name)) this.#reads.set(name, { deadline: now, attempts: 0 })
  }
  /** Sends a setting the customer changed. Throws when it can't be that. */
  setValue(name: string, text: string, now: number): void {
    const p = this.definition.parameters.get(name)
    const controls = this.definition.controls(this.values)
    if (!p || !this.canEdit(name, controls)) throw new Error('Setting is not currently editable')
    const value = p.validate(text, controls.get(name)!)
    this.#reads.delete(name)
    this.errors.delete(name)
    this.#failed.delete(name)
    this.#writes.set(name, { value, attempts: 1, deadline: now + RETRY, expires: now + EXPIRES, inProgress: false })
    this.status = `Applying ${p.description}`
    this.#sendValue(name, value)
  }
  #sendValue(name: string, value: CameraValue): void {
    const p = this.definition.parameters.get(name)!
    // the bytes of a number, in what the message calls text
    this.#send('PARAM_EXT_SET', { ...this.#to, param_id: name, param_value: p.encode(value) as unknown as string, param_type: p.wireType })
  }
  #received(name: string, value: CameraValue, now: number, update: boolean): void {
    const changed = this.values.has(name) && !sameValue(this.values.get(name), value)
    this.values.set(name, value)
    this.#reads.delete(name)
    const error = this.errors.get(name)
    if (!this.#failed.has(name)) this.errors.delete(name)
    else if (error !== undefined) this.errors.set(name, error.replace('camera state is unconfirmed', 'current camera value has been read back'))
    if (update || changed) for (const target of this.definition.parameters.get(name)!.updates) this.#read(target, now + 500)
  }
  #writeFailed(name: string, error: string, now: number): void {
    this.#writes.delete(name)
    this.values.delete(name)
    this.#failed.add(name)
    this.errors.set(name, error)
    this.#read(name, now)
  }

  receive(m: ExtMessage, now: number): void {
    const { name, ack } = m
    const p = this.definition.parameters.get(name)
    if (!p) return
    if (m.type !== p.wireType) return void this.errors.set(name, 'Camera returned a different parameter type')
    const pending = this.#writes.get(name)
    if (ack === undefined && pending) return // what is read does not confirm a write
    if (ack === IN_PROGRESS) {
      if (pending) {
        pending.inProgress = true
        pending.deadline = pending.expires
      }
      return
    }
    if (ack !== undefined && ack !== ACCEPTED) {
      if (!pending) return
      this.#writeFailed(name, `Camera rejected setting: ${ackName[ack] ?? ack}`, now)
      this.status = `${p.description}: ${this.errors.get(name)}`
      return
    }
    let value: CameraValue
    try {
      value = p.decode(m.value, m.type)
    } catch (e) {
      return void this.errors.set(name, (e as Error).message)
    }
    const adjusted = pending !== undefined && !sameValue(value, pending.value)
    this.#writes.delete(name)
    if (ack !== undefined) this.errors.delete(name)
    this.#received(name, value, now, ack !== undefined)
    // a camera may round a setting: show what it says it took, and make sure
    if (adjusted) this.#read(name, now)
    if (this.#reads.size === 0 && this.#writes.size === 0)
      this.status = this.errors.size > 0 ? 'Some settings are unavailable or could not be applied' : 'Camera settings up to date'
  }

  /** Asks again for what did not come, at most five each 200 ms. Every 100 ms or so. */
  tick(now: number): void {
    let sent = 0
    for (const [name, r] of [...this.#reads]) {
      if (now < r.deadline || now < this.#nextBatch || sent >= 5) continue
      if (r.attempts >= 3) {
        this.#reads.delete(name)
        if (!this.errors.has(name)) this.errors.set(name, 'Camera did not respond')
        this.status = 'Some camera settings did not respond'
        continue
      }
      this.#send('PARAM_EXT_REQUEST_READ', { ...this.#to, param_index: -1, param_id: name })
      r.attempts++
      r.deadline = now + RETRY
      sent++
    }
    if (sent > 0) this.#nextBatch = now + 200
    for (const [name, w] of [...this.#writes]) {
      if (now < w.deadline && now < w.expires) continue
      if (w.inProgress || w.attempts >= 3 || now >= w.expires) {
        this.#writeFailed(name, 'Write timed out; camera state is unconfirmed', now)
        this.status = `${name}: write timed out`
      } else {
        this.#sendValue(name, w.value)
        w.attempts++
        w.deadline = now + RETRY
      }
    }
  }

  /** What the window shows of it. */
  view(): CameraSettingsView {
    const controls = this.definition.controls(this.values)
    const readable = [...this.definition.parameters.values()].filter((p) => !p.writeOnly)
    return {
      model: this.definition.model, status: `${this.status} — ${readable.filter((p) => this.values.has(p.name)).length}/${readable.length} settings read`,
      rows: [...controls].map(([name, options]) => {
        const p = this.definition.parameters.get(name)!
        const show = (v: CameraValue | undefined) => formatValue(v, p.wireType === 9)
        const value = this.values.get(name)
        return {
          name, description: p.description, value: value === undefined ? null : show(value), options: options.map((o) => ({ label: o.label, value: show(o.value) })),
          min: p.min === undefined ? null : show(p.min), max: p.max === undefined ? null : show(p.max), step: p.step ?? null, whole: p.wireType <= 8,
          editable: this.canEdit(name, controls), readOnly: p.readOnly, writeOnly: p.writeOnly, pending: this.isPending(name), error: this.errors.get(name) ?? null,
        }
      }),
    }
  }
}
export interface CameraSettingRow {
  name: string
  description: string
  /** null until the camera has told it */
  value: string | null
  options: { label: string; value: string }[]
  min: string | null
  max: string | null
  step: string | null
  whole: boolean
  editable: boolean
  readOnly: boolean
  writeOnly: boolean
  pending: boolean
  error: string | null
}
export interface CameraSettingsView { model: string; status: string; rows: CameraSettingRow[] }
