/**
 * What the documentation says of parameters. The copy that comes with the app first, then ArduPilot's own for the vehicle's
 * version, which the services process fetches and reads: nothing is parsed here that would hold the interface up.
 */
import { useMemo } from 'react'
import { create } from 'zustand'
import { ParamMetadata, unpackMetadata, type MetaFile, type MetaPack, type ParamMeta } from '@tgcs/core/params/metadata.ts'
import { versionOf } from '@tgcs/core/params/version.ts'
import { services, useSelectedVehicle } from '../stores/index.ts'
import backup from '../../assets/param-metadata.json?url'

/** grows each time there is more */
const useVersion = create<{ version: number }>(() => ({ version: 0 }))
const more = () => useVersion.setState((s) => ({ version: s.version + 1 }))

/** One for each firmware and version: two vehicles of different ones each have their own. TP has one for the whole program. */
const known = new Map<string, { metadata: ParamMetadata; firmware: string; version: string | undefined }>()
let ours: ReadonlyMap<string, MetaFile> | undefined
let loading = false
function load(): void {
  if (loading) return
  loading = true
  fetch(backup).then((r) => r.json()).then((pack: MetaPack) => {
    ours = unpackMetadata(pack)
    for (const { metadata } of known.values()) withOurs(metadata)
    more()
  }).catch((e: unknown) => {
    loading = false
    console.error('The parameter descriptions:', e)
  })
  services.on('paramDocs', () => void askAll())
  services.onAttach((restarted) => restarted && void askAll())
}
function withOurs(m: ParamMetadata): void {
  if (!ours) return
  m.setBackup(ours)
  const px4 = ours.get('PX4')
  if (px4) m.setPx4(px4)
}
const askAll = () => Promise.all([...known.values()].map(ask))
async function ask({ metadata, firmware, version }: { metadata: ParamMetadata; firmware: string; version: string | undefined }): Promise<void> {
  try {
    const docs = await services.call('paramDocs.get', { firmware, ...(version !== undefined && { version }) })
    if (!docs) return
    for (const [vehicle, file] of unpackMetadata(docs.pack)) metadata.setPdef(vehicle, file)
    more()
  } catch (e) {
    console.warn('The parameter descriptions:', e)
  }
}
/** What is known now for a firmware of TP's names, and a version of it as the vehicle tells it ("ArduCopter V4.6.0 (3fc7011a)"). */
export function metadataFor(firmware: string, versionString = ''): ParamMetadata {
  load()
  const version = versionOf(versionString)
  const id = `${firmware} ${version ?? ''}`
  let k = known.get(id)
  if (!k) {
    k = { metadata: new ParamMetadata(), firmware, version }
    withOurs(k.metadata)
    known.set(id, k)
    void ask(k)
  }
  return k.metadata
}

/** A function from a name to what is known of it, for the selected vehicle's firmware. It changes as more is loaded. */
export function useMeta(): (name: string) => ParamMeta | undefined {
  const loaded = useVersion((s) => s.version)
  const vehicle = useSelectedVehicle()
  const firmware = vehicle?.firmware ?? 'ArduCopter2'
  const versionString = vehicle?.versionString
  return useMemo(() => {
    // it is what makes the same question give another answer
    void loaded
    const metadata = metadataFor(firmware, versionString)
    return (name: string) => metadata.get(name, firmware)
  }, [loaded, firmware, versionString])
}
export const useParamMeta = (name: string | undefined): ParamMeta | undefined => {
  const meta = useMeta()
  return name === undefined ? undefined : meta(name)
}
