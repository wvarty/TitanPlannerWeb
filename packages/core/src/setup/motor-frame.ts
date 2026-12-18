/**
 * Multirotor frames: which diagram each class and type has, and what is in it. The diagrams are ArduPilot's, in
 * core/data/MotorFrames. TP Utilities/MotorFrame.cs and MotorFrameImages.cs, ConfigFrameClassType.Layout.cs.
 */
import { XMLParser, XMLValidator } from 'fast-xml-parser'

const FILES: Record<string, string> = Object.fromEntries([
  'm_01_00_quad_plus', 'm_01_01_quad_x', 'm_01_02_quad_v', 'm_01_03_quad_h', 'm_01_04_quad_v_tail', 'm_01_05_quad_a_tail', 'm_01_06_quad_plus_rev', 'm_01_12_quad_x_bf', 'm_01_13_quad_x_dji',
  'm_01_14_quad_x_cw', 'm_01_16_quad_plus_nyt', 'm_01_17_quad_x_nyt', 'm_01_18_quad_x_bf_rev', 'm_01_19_quad_y4a', 'm_02_00_hexa_plus', 'm_02_01_hexa_x', 'm_02_03_hexa_h', 'm_02_13_hexa_x_dji',
  'm_02_14_hexa_x_cw', 'm_03_00_octo_plus', 'm_03_01_octo_x', 'm_03_02_octo_v', 'm_03_03_octo_h', 'm_03_13_octo_x_dji', 'm_03_14_octo_x_cw', 'm_03_15_octo_i', 'm_04_00_octo_quad_plus',
  'm_04_01_octo_quad_x', 'm_04_02_octo_quad_v', 'm_04_03_octo_quad_h', 'm_04_12_octo_quad_x_bf', 'm_04_14_octo_quad_x_cw', 'm_04_18_octo_quad_x_bf_rev', 'm_05_00_y6_a', 'm_05_10_y6_b',
  'm_05_11_y6_f', 'm_07_00_tricopter', 'm_07_06_tricopter_pitch_rev', 'm_10_00_bicopter', 'm_12_00_dodecahexa_plus', 'm_12_01_dodecahexa_x', 'm_14_00_deca_plus', 'm_14_01_deca_x_and_cw_x',
].map((f) => [`${Number(f.slice(2, 4))}/${Number(f.slice(5, 7))}`, `${f}.svg`]))
/** every class and type there is a diagram for */
export const frames: readonly { frameClass: number; frameType: number }[] = Object.keys(FILES).map((k) => {
  const [frameClass = 0, frameType = 0] = k.split('/').map(Number)
  return { frameClass, frameType }
})
/** FRAME_CLASS */
export const CLASS = { undefined: 0, quad: 1, hexa: 2, octa: 3, octaQuad: 4, y6: 5, heli: 6, tri: 7, tailsitter: 10, dodecaHexa: 12, deca: 14 } as const

export function frameFile(frameClass: number, frameType: number): string | undefined {
  return FILES[`${frameClass}/${frameType}`] ??
    // a Y6 or a tricopter of a type that isn't its own (X, as new ones are set) is flown as the plain one
    (frameClass === CLASS.y6 || frameClass === CLASS.tri ? FILES[`${frameClass}/0`]
    // a deca X has its motors clockwise already
    : frameClass === CLASS.deca && frameType === 14 ? FILES['14/1'] : undefined)
}

export interface FrameMotor {
  /** its number, or L or R on a bicopter */
  number: string
  /** A for the first a test in order spins; undefined on a bicopter */
  letter: string | undefined
  /** right and down from the frame's middle, seen from above with the nose up, in the diagram's units */
  x: number
  y: number
  turns: 'CW' | 'CCW' | undefined
  /** the servo that tilts a tricopter's tail, which is tested as a motor is */
  servo: boolean
  /** over (1) or under (-1) another motor on the same arm, or 0 for one on its own */
  level: number
  /** in words: "Front right", "Rear, top" */
  place: string
}
export interface MotorFrame {
  /** by letter */
  motors: FrameMotor[]
  arms: { x1: number; y1: number; x2: number; y2: number }[]
  /** what the diagram says under it, such as what a bicopter's L and R are */
  notes: string[]
}
/** a propeller's radius in the diagrams */
export const PROPELLER = 101

type Node = Record<string, unknown>
const list = (v: unknown): Node[] => (v === undefined ? [] : (Array.isArray(v) ? v : [v]) as unknown[]).map((n) => (typeof n === 'object' && n !== null ? n : { '#text': n }) as Node)
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false })

/**
 * The frame in a diagram, or undefined for one that isn't as ArduPilot's are: what they are made of is in groups by name
 * (the motors, their numbers, their letters), each in the same order.
 */
export function parseMotorFrame(svg: string | undefined): MotorFrame | undefined {
  if (!svg || XMLValidator.validate(svg) !== true) return undefined
  const groups = new Map<string, Node>()
  const walk = (n: unknown) => {
    if (typeof n !== 'object' || n === null) return
    for (const [tag, v] of Object.entries(n)) {
      if (tag.startsWith('@')) continue
      for (const child of Array.isArray(v) ? (v as unknown[]) : [v]) {
        const id = tag === 'g' ? (child as Node)['@id'] : undefined
        if (typeof id === 'string' && !groups.has(id)) groups.set(id, child as Node)
        walk(child)
      }
    }
  }
  walk(parser.parse(svg))
  const inGroup = (group: string, kind: string) => list(groups.get(group)?.[kind])
  const num = (n: Node, name: string) => Number(n[`@${name}`] ?? 0)
  const text = (n: Node) => String(n['#text'] ?? '').trim()

  const motors: FrameMotor[] = []
  // a frame with motors over one another has its groups once for each level
  for (const [level, suffix] of [[0, ''], [1, '-top'], [0, '-middle'], [-1, '-bottom']] as const) {
    const uses = inGroup(`layer-motors${suffix}`, 'use')
    const numbers = inGroup(suffix === '' ? 'layer-motor-numbers' : `layer-numbers${suffix}`, 'text')
    const letters = inGroup(suffix === '' ? 'layer-motor-letters' : `layer-letters${suffix}`, 'text')
    if (numbers.length !== uses.length || (letters.length !== 0 && letters.length !== uses.length)) return undefined
    motors.push(...uses.map((use, i): FrameMotor => {
      const kind = String(use['@xlink:href'] ?? use['@href'] ?? '')
      return {
        number: text(numbers[i]!), letter: letters[i] && text(letters[i]), x: num(use, 'x'), y: num(use, 'y'), level, servo: kind.includes('servo'),
        turns: kind.includes('CCW') ? 'CCW' : kind.includes('CW') ? 'CW' : undefined, place: '',
      }
    }))
  }
  if (motors.length === 0 || motors.some((m) => !Number.isFinite(m.x + m.y))) return undefined
  namePlaces(motors)
  const seen = new Set<string>()
  return {
    motors: motors.sort((a, b) => ((a.letter ?? a.number) < (b.letter ?? b.number) ? -1 : 1)),
    arms: [...inGroup('layer-frame', 'line'), ...inGroup('layer-frame-3d', 'line')]
      .map((l) => ({ x1: num(l, 'x1'), y1: num(l, 'y1'), x2: num(l, 'x2'), y2: num(l, 'y2') }))
      .filter((a) => !seen.has(JSON.stringify(a)) && seen.add(JSON.stringify(a))),
    notes: inGroup('layer-frame-notes', 'text').map(text),
  }
}

/** what is nearer than this to straight ahead, to a side or to behind is there */
const STRAIGHT = 8
/** In words. Of two in the same quarter, the one nearer to straight ahead or behind is "Front right", and the other "Right front". */
function namePlaces(motors: FrameMotor[]): void {
  // from the nose (0) to the tail (180), on either side
  const from = (m: FrameMotor) => (Math.abs(Math.atan2(m.x, -m.y)) * 180) / Math.PI
  const alongOf = (m: FrameMotor) => Math.min(from(m), 180 - from(m))
  for (const m of motors) {
    const along = alongOf(m), ahead = m.y < 0 ? 'Front' : 'Rear', side = m.x > 0 ? 'Right' : 'Left'
    if (m.servo) m.place = 'Tail servo'
    else if (along < STRAIGHT) m.place = ahead
    else if (along > 90 - STRAIGHT) m.place = side
    else if (motors.some((a) => !a.servo && a.x > 0 === m.x > 0 && a.y < 0 === m.y < 0 && alongOf(a) < along - 1 && alongOf(a) >= STRAIGHT)) m.place = `${side} ${ahead.toLowerCase()}`
    else m.place = `${ahead} ${side.toLowerCase()}`
    if (m.level !== 0) m.place += m.level > 0 ? ', top' : ', bottom'
  }
}

// ---- the frame page

/** the types' order: those most fly first */
const TYPE_ORDER = [1, 12, 18, 13, 14, 0, 3, 2, 15, 4, 5, 19, 10, 11, 6, 17, 16]
/** A Y6 flies as Y6A with any type that isn't another Y6's, and a deca has one X. */
export const sameType = (frameClass: number, type: number): number =>
  (frameClass === CLASS.y6 && type !== 10 && type !== 11) || (frameClass === CLASS.deca && type === 14) ? 1 : type

/** The types ArduPilot has for a class, of those the firmware lists; none where there is nothing to pick. */
export function typesOf(frameClass: number, offered: readonly number[]): number[] {
  const all = [...new Set(frames.filter((f) => f.frameClass === frameClass).map((f) => sameType(frameClass, f.frameType)))]
    .filter((t) => offered.length === 0 || offered.includes(t)).sort((a, b) => TYPE_ORDER.indexOf(a) - TYPE_ORDER.indexOf(b))
  return all.length < 2 ? [] : all
}
/** A type's name, and what sets it apart. */
export function typeName(frameClass: number, type: number): { name: string; about: string } {
  // four arms as an X has, of which an H only turns the other way
  const four = frameClass === CLASS.quad || frameClass === CLASS.octaQuad
  const known: Record<number, [string, string]> = {
    0: ['Plus', 'One arm forward'], 1: frameClass === CLASS.y6 ? ['Y6A', 'The older Y6'] : ['X', "ArduPilot's order"], 2: ['V', 'Wider at the front'],
    3: ['H', four ? 'Turns opposite to X' : 'Arms in an H'], 4: ['V-tail', 'Rear blows outward'], 5: ['A-tail', 'Rear blows inward'], 6: ['Plus', 'Turns the other way'],
    10: ['Y6B', 'Top props clockwise'], 11: ['Y6F', 'FireFly Y6'], 12: ['Betaflight X', 'Props in'], 13: ['DJI X', "DJI's order"], 14: ['Clockwise X', 'Numbered clockwise'],
    15: ['I', 'An H on its side'], 16: ['Plus', 'No yaw from torque'], 17: ['X', 'No yaw from torque'], 18: ['Betaflight X', 'Props out'], 19: ['Y4', '2 motors at the rear'],
  }
  const [name, about] = known[type] ?? [`${type}`, '']
  return { name, about }
}
/** The classes that have a tile, of those the firmware lists. */
export function classTiles(offered: readonly number[], plane: boolean): { value: number; name: string; about: string }[] {
  const tiles: [number, string, string][] = [
    [CLASS.quad, 'Quad', '4 motors'], [CLASS.hexa, 'Hexa', '6 motors'], [CLASS.octa, 'Octa', '8 motors'], [CLASS.octaQuad, 'OctaQuad', '8 motors, 4 arms'], [CLASS.y6, 'Y6', '6 motors, 3 arms'],
    [CLASS.tri, 'Tri', '3 motors'], plane ? [CLASS.tailsitter, 'Single or dual', 'Tailsitters'] : [CLASS.tailsitter, 'Bicopter', '2 motors'], [CLASS.heli, 'Heli', 'Needs heli firmware'],
  ]
  return tiles.filter(([value]) => offered.includes(value)).map(([value, name, about]) => ({ value, name, about }))
}
/** What is wrong with the frame as it is set, or undefined. */
export function frameWarning(frameClass: number, type: number, offeredTypes: readonly number[], className: string, nameOfType: string): string | undefined {
  if (frameClass === 0) return "No frame is set, so the motors don't run. Pick yours above."
  const types = typesOf(frameClass, offeredTypes)
  return types.length > 0 && !types.includes(sameType(frameClass, type)) ? `${className} has no type ${nameOfType}, so its motors don't run. Pick one below.` : undefined
}
