/** ArduPilot's description of its log messages, LogMessages.xml from autotest.ardupilot.org. TP ExtLibs/ArduPilot/LogMetaData.cs. */
import { XMLParser } from 'fast-xml-parser'

export interface FieldDoc { name: string; description: string; bits?: { name: string; mask: number; description: string }[] }
export interface MessageDoc { name: string; description: string; fields: FieldDoc[] }

export const LOG_DOC_VEHICLES = ['Copter', 'Plane', 'Rover', 'Sub', 'Tracker', 'Blimp'] as const
/** TP loads four and lets the last one read describe every log. */
export function logDocVehicle(vehicle: string, firmware: string | undefined): string {
  const text = `${vehicle} ${firmware ?? ''}`.toLowerCase()
  return LOG_DOC_VEHICLES.find((v) => text.includes(v.toLowerCase())) ?? 'Copter'
}

type Node = { '@name'?: string; description?: unknown; fields?: { field?: Node[] }; bitmask?: { bit?: (Node & { value?: unknown })[] } }
export function parseLogDocs(xml: string): MessageDoc[] {
  const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', isArray: (n) => n === 'logformat' || n === 'field' || n === 'bit', parseTagValue: false })
    .parse(xml) as { loggermessagefile?: { logformat?: Node[] } }
  const text = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '')
  return (doc.loggermessagefile?.logformat ?? []).map((m) => ({
    name: m['@name'] ?? '', description: text(m.description),
    fields: (m.fields?.field ?? []).map((f) => {
      const bits = (f.bitmask?.bit ?? []).map((b) => ({ name: b['@name'] ?? '', mask: Number(text(b.value)) >>> 0, description: text(b.description) })).filter((b) => b.mask > 0)
      return { name: f['@name'] ?? '', description: text(f.description), ...(bits.length > 0 ? { bits } : {}) }
    }),
  }))
}
