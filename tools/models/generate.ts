/**
 * TP's vehicle models (Resources/*.stl, GPL v3) as small files for the 3D map: node tools/models/generate.ts <Titan Planner's folder>
 * TP has the same model under each multirotor's name, so there is one of it.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { MODEL_NAMES, packModel, parseStl } from '../../packages/core/src/map3d/model.ts'

const from = process.argv[2] ?? join(import.meta.dirname, '../../../TitanPlanner')
for (const name of MODEL_NAMES) {
  const model = parseStl(readFileSync(join(from, 'Resources', `${name}.stl`)))
  const packed = packModel(model)
  writeFileSync(join(import.meta.dirname, '../../packages/ui/src/map3d/assets', `${name}.bin`), packed)
  console.log(`${name}: ${model.length / 9} triangles, ${(packed.length / 1024).toFixed(0)} KB`)
}
