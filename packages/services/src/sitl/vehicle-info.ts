/** ArduPilot's Tools/autotest/pysim/vehicleinfo.py: which default parameter files go with a simulator model. */

type Value = string | number | boolean | null | Value[] | { [key: string]: Value }

/** The dictionary's own tokens, up to the brace that closes it: what follows is Python. */
function tokens(text: string): string[] {
  const start = text.indexOf('{', Math.max(0, text.search(/self\.options\s*=/)))
  const token = /\s+|#[^\n]*|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|[{}[\](),:]|[\w.+-]+)/y
  token.lastIndex = start
  const out: string[] = []
  for (let depth = 0; start >= 0;) {
    const m = token.exec(text)
    if (!m) break
    if (m[1] === undefined) continue
    out.push(m[1])
    if (m[1] === '{') depth++
    if (m[1] === '}' && --depth === 0) return out
  }
  throw new Error("Can't read vehicleinfo.py")
}

/** TP SITL.cleanupJson edits the file into JSON with regular expressions; this reads the Python literal. */
export function parseVehicleInfo(text: string): Record<string, Value> {
  const list = tokens(text)
  let i = 0
  const isText = () => list[i]?.[0] === '"' || list[i]?.[0] === "'"
  const items = (end: string, item: () => void) => {
    while (list[i] !== end) {
      item()
      if (list[i] === ',') i++
      else if (list[i] !== end) throw new Error("Can't read vehicleinfo.py")
    }
    i++
  }
  const value = (): Value => {
    if (isText()) {
      let s = ''
      while (isText()) s += list[i++]!.slice(1, -1).replace(/\\(.)/g, '$1')
      return s
    }
    const t = list[i++]
    switch (t) {
      case '{': {
        const out: Record<string, Value> = {}
        items('}', () => {
          const key = String(value())
          if (list[i++] !== ':') throw new Error("Can't read vehicleinfo.py")
          out[key] = value()
        })
        return out
      }
      case '[':
      case '(': {
        const out: Value[] = []
        items(t === '[' ? ']' : ')', () => out.push(value()))
        return out
      }
      case 'True': return true
      case 'False': return false
      case 'None': return null
    }
    const n = Number(t)
    if (Number.isNaN(n)) throw new Error("Can't read vehicleinfo.py")
    return n
  }
  return value() as Record<string, Value>
}

const child = (v: Value | undefined, key: string): Value | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) && Object.hasOwn(v, key) ? v[key] : undefined

/** options_for_frame in vehicleinfo.py: a model that isn't in a vehicle's list takes after the one whose name it starts with. */
const PREFIXES = ['octa', 'tri', 'y6', 'firefly', 'heli', 'gazebo', 'last_letter', 'jsbsim', 'quadplane', 'plane-elevon', 'plane-vtail', 'plane', 'airsim']

/**
 * The default parameter files of a model, relative to Tools/autotest. A frame belongs to one vehicle, so that vehicle's
 * list is looked at first; then every vehicle in turn, as TP SITL.GetDefaultConfig does. TP leaves a model that isn't
 * listed without parameters.
 */
export function defaultParamFiles(info: Record<string, Value>, vehicle: string, model: string): string[] {
  const frames = (v: string) => child(info[v], 'frames') ?? {}
  const filesOf = (frame: Value | undefined): string[] | undefined => {
    const files = child(frame, 'default_params_filename')
    if (typeof files === 'string') return [files]
    return Array.isArray(files) ? files.filter((f) => typeof f === 'string') : undefined
  }
  const all = [vehicle, ...Object.keys(info)]
  for (const v of all) {
    const files = filesOf(child(frames(v), model))
    if (files) return files
  }
  if (all.some((v) => child(frames(v), model) !== undefined)) return []
  // ArduPilot reads a model's name without regard to case (SITL_cmdline.cpp), and "copter" is its other name for "quad" (SIM_Frame.cpp)
  const own = frames(vehicle)
  const name = model === 'copter' ? 'quad' : model.toLowerCase()
  const like = Object.keys(own).find((f) => f.toLowerCase() === name) ?? PREFIXES.find((p) => model.startsWith(p) && child(own, p)) ?? (model.endsWith('-heli') ? 'heli' : undefined)
  return (like !== undefined && filesOf(child(own, like))) || []
}
