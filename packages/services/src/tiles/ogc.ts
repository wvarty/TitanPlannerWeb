/** WMS and WMTS servers' lists of layers, and WMTS tile addresses. */
import type { MapLayer } from '@tgcs/core/api/services.ts'
import { XMLParser } from 'fast-xml-parser'

type Node = { [key: string]: unknown }
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', removeNSPrefix: true, parseTagValue: false, parseAttributeValue: false })
const list = (v: unknown): unknown[] => (v === undefined ? [] : Array.isArray(v) ? v : [v])
const nodes = (v: unknown): Node[] => list(v).map((n) => (n && typeof n === 'object' ? (n as Node) : { '#text': n }))
const text = (v: unknown): string => {
  const n = list(v)[0]
  return String(n && typeof n === 'object' ? ((n as Node)['#text'] ?? '') : (n ?? '')).trim()
}

/** TP FlightPlanner.BuildGetCapabilitityRequest */
export function wmsCapabilitiesUrl(url: string): string {
  const join = !url.includes('?') ? '?' : url.endsWith('?') ? '' : '&'
  return `${url}${join}version=1.1.0&Request=GetCapabilities&service=WMS`
}

/** A WMS 1.1 server's layers, when it can give PNG pictures in degrees. TP FlightPlanner.ProcessWmsCapabilitesRequest. */
export function parseWmsLayers(xml: string): MapLayer[] {
  const root = (parser.parse(xml) as Node)['WMT_MS_Capabilities'] as Node | undefined
  if (!root) throw new Error('Invalid WMS Server response: not a WMS 1.1 capabilities document.')
  const capability = nodes(root['Capability'])[0] ?? {}
  const getMap = nodes(nodes(capability['Request'])[0]?.['GetMap'])
  if (getMap.length !== 1) throw new Error('Invalid WMS Server response: Invalid number of GetMap elements.')
  if (!list(getMap[0]!['Format']).some((f) => text(f).includes('image/png'))) {
    throw new Error('Invalid WMS Server response: Server unable to return PNG images.')
  }
  const layers: MapLayer[] = []
  let degrees = false
  const visit = (layer: Node, top: boolean) => {
    degrees ||= list(layer['SRS']).some((s) => text(s).includes('EPSG:4326'))
    const id = text(layer['Name'])
    if (!top && id) layers.push({ id, title: text(layer['Title']) || id })
    for (const child of nodes(layer['Layer'])) visit(child, false)
  }
  for (const layer of nodes(capability['Layer'])) visit(layer, true)
  if (!degrees) throw new Error('Invalid WMS Server response: Server unable to return EPSG:4326 / WGS84 compatible images.')
  return layers
}

export interface WmtsLayer extends MapLayer {
  /** undefined where the server has no such zoom */
  url(x: number, y: number, z: number): string | undefined
}

/** the scale denominator of zoom 0 in the GoogleMapsCompatible set, OGC 07-057r7 annex E.4 */
const SCALE_0 = 559_082_264.0287178

/**
 * A WMTS server's layers that come in 256-pixel tiles on the Web Mercator grid. TP uses BruTile, which lists every
 * layer and takes the zoom for the place in its matrix set, whatever its projection.
 */
export function parseWmtsLayers(xml: string): WmtsLayer[] {
  const root = (parser.parse(xml) as Node)['Capabilities'] as Node | undefined
  const contents = nodes(root?.['Contents'])[0]
  if (!root || !contents) throw new Error('Not a WMTS capabilities document')

  const sets = new Map<string, Map<number, string>>()
  for (const set of nodes(contents['TileMatrixSet'])) {
    if (!/EPSG:.*(3857|900913|102100)$/.test(text(set['SupportedCRS']))) continue
    const zooms = new Map<number, string>()
    for (const m of nodes(set['TileMatrix'])) {
      const z = Math.log2(SCALE_0 / Number(text(m['ScaleDenominator'])))
      const n = Math.round(z)
      if (Math.abs(z - n) < 0.01 && text(m['TileWidth']) === '256' && Number(text(m['MatrixWidth'])) === 2 ** n) zooms.set(n, text(m['Identifier']))
    }
    if (zooms.size) sets.set(text(set['Identifier']), zooms)
  }

  const operation = nodes(nodes(root['OperationsMetadata'])[0]?.['Operation']).find((o) => o['@name'] === 'GetTile')
  const gets = nodes(nodes(nodes(operation?.['DCP'])[0]?.['HTTP'])[0]?.['Get'])
  const kvp = String(gets.find((g) => JSON.stringify(g).includes('KVP'))?.['@href'] ?? gets[0]?.['@href'] ?? '')

  const layers: WmtsLayer[] = []
  for (const layer of nodes(contents['Layer'])) {
    const id = text(layer['Identifier'])
    const set = nodes(layer['TileMatrixSetLink']).map((l) => text(l['TileMatrixSet'])).find((s) => sets.has(s))
    if (!id || !set) continue
    const zooms = sets.get(set)!
    const styles = nodes(layer['Style'])
    const style = text((styles.find((s) => s['@isDefault'] === 'true') ?? styles[0])?.['Identifier'])
    const image = (f: string) => /^image\/(png|jpe?g|webp)/.test(f)
    const resource = nodes(layer['ResourceURL']).find((r) => r['@resourceType'] === 'tile' && image(String(r['@format'])))
    const format = list(layer['Format']).map(text).find(image) ?? 'image/png'
    const values: Record<string, string> = { style, tilematrixset: set, layer: id }
    for (const d of nodes(layer['Dimension'])) values[text(d['Identifier']).toLowerCase()] = text(d['Default'])
    if (!resource && !kvp) continue
    layers.push({
      id, title: text(layer['Title']) || id,
      url(x, y, z) {
        const matrix = zooms.get(z)
        if (matrix === undefined) return undefined
        if (resource) {
          const v: Record<string, string> = { ...values, tilematrix: matrix, tilecol: String(x), tilerow: String(y) }
          return String(resource['@template']).replace(/\{([^}]+)\}/g, (all, name: string) => (name.toLowerCase() in v ? encodeURIComponent(v[name.toLowerCase()]!) : all))
        }
        const q = new URLSearchParams({
          SERVICE: 'WMTS', REQUEST: 'GetTile', VERSION: '1.0.0', LAYER: id, STYLE: style, FORMAT: format,
          TILEMATRIXSET: set, TILEMATRIX: matrix, TILEROW: String(y), TILECOL: String(x),
        })
        return `${kvp}${!kvp.includes('?') ? '?' : /[?&]$/.test(kvp) ? '' : '&'}${q}`
      },
    })
  }
  return layers
}
