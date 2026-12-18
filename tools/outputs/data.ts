/**
 * Makes packages/outputs/src/data from Titan Planner's files: the EGM96 coefficients, the airports its maps show, and its no-fly
 * zones. `node tools/outputs/data.ts <Titan Planner's source>`
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { readOurAirports } from '../../packages/core/src/outputs/airports.ts'

const tp = process.argv[2]
if (!tp) throw new Error('Give the path of Titan Planner’s source')
const out = join(import.meta.dirname, '../../packages/outputs/src/data')
mkdirSync(out, { recursive: true })
const write = (name: string, data: unknown) => writeFileSync(join(out, name), `${JSON.stringify(data)}\n`)

const coef = readFileSync(join(tp, 'ExtLibs/GeoidHeightsDotNet/GeoidHeights/Coef.cs'), 'utf8')
const packed = (name: string) => {
  const [, list] = new RegExp(`double\\[\\] ${name} = \\{([^}]*)\\}`).exec(coef) ?? []
  if (list === undefined) throw new Error(`No ${name}`)
  return deflateRawSync(Buffer.from(Float32Array.from(list.split(',').filter((s) => s.trim()), Number).buffer)).toString('base64')
}
write('egm96.json', { cc: packed('cc'), cs: packed('cs'), hc: packed('hc'), hs: packed('hs') })

const places = readOurAirports(readFileSync(join(tp, 'airports.csv'), 'utf8'))
write('airports.json', { packed: deflateRawSync(JSON.stringify(places.map((a) => [Number(a.lat.toFixed(5)), Number(a.lng.toFixed(5)), a.name]))).toString('base64') })

const zones = ['Drone No Fly Zones.kmz', 'SouthAfricaNoRPASOutlined.kmz', 'UASZoneVersion 30072024165413.kmz', 'regions_11_april_2023.kmz']
write('nofly.json', Object.fromEntries(zones.map((z) => [z, readFileSync(join(tp, 'NoFly', z)).toString('base64')])))
write('plane.json', { packed: deflateRawSync(readFileSync(join(tp, 'block_plane_0.dae'))).toString('base64') })
console.log(`${places.length} airports, ${zones.length} no-fly files`)
