/**
 * Writes packages/ui/assets/param-metadata.json: what the files that come with TP say of ArduPilot's and PX4's parameters
 * (packages/core/data/ParameterMetaDataBackup.xml and ParameterFactMetaData.xml), and of TitanLRS's
 * (TitanLRS.apm.pdef.xml, which TitanLRS's python/gen_param_metadata.py makes), read and made small, so that the interface
 * parses 1 MB of JSON and not 4 MB of XML. Usage: node param-metadata.ts
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { packMetadata, parseMetaDataBackup, parsePdef, parsePx4, unprefixed } from '../../packages/core/src/params/metadata.ts'

const root = resolve(import.meta.dirname, '../..')
const read = (name: string) => readFileSync(resolve(root, 'packages/core/data', name), 'utf8')
// TP's fork ships it beside the program and reads it for the TitanLRS firmware, which has nothing to download
// (ParameterMetaDataRepositoryAPMpdef.Reload): here it is one more of the files that come with the app, by its own names
const titanLrs = unprefixed(parsePdef(read('TitanLRS.apm.pdef.xml')), 'TitanLRS')
const pack = packMetadata([...parseMetaDataBackup(read('ParameterMetaDataBackup.xml')), ['PX4', parsePx4(read('ParameterFactMetaData.xml'))], ['TitanLRS', titanLrs]])
writeFileSync(resolve(root, 'packages/ui/assets/param-metadata.json'), JSON.stringify(pack))
console.log(`${pack.entries.length} entries; ${Object.entries(pack.files).map(([f, p]) => `${f} ${Object.keys(p).length}`).join(', ')}`)
