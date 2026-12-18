/**
 * Writes packages/ui/assets/param-metadata.json: what the files that come with TP say of ArduPilot's and PX4's parameters
 * (packages/core/data/ParameterMetaDataBackup.xml and ParameterFactMetaData.xml), read and made small, so that the interface
 * parses 1 MB of JSON and not 4 MB of XML. Usage: node param-metadata.ts
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { packMetadata, parseMetaDataBackup, parsePx4 } from '../../packages/core/src/params/metadata.ts'

const root = resolve(import.meta.dirname, '../..')
const read = (name: string) => readFileSync(resolve(root, 'packages/core/data', name), 'utf8')
const pack = packMetadata([...parseMetaDataBackup(read('ParameterMetaDataBackup.xml')), ['PX4', parsePx4(read('ParameterFactMetaData.xml'))]])
writeFileSync(resolve(root, 'packages/ui/assets/param-metadata.json'), JSON.stringify(pack))
console.log(`${pack.entries.length} entries; ${Object.entries(pack.files).map(([f, p]) => `${f} ${Object.keys(p).length}`).join(', ')}`)
