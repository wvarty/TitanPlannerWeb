import type { ParamsOf } from '../rpc/index.ts'
import type { servicesMethods } from './services.ts'

export type ServicesConfig = ParamsOf<(typeof servicesMethods)['services.configure']>
const opacity = (text: string): number => (text.trim() && Number(text) >= 0 && Number(text) <= 1 ? Number(text) : 1)

/**
 * `services.configure` from the settings. TP's keys where TP has the setting (FlightPlanner.cs, Mapbox.cs, Program.cs); those
 * with a lower case name are this project's: TP keeps its WMTS layer as a place in a list, and has nothing like the others.
 */
export function servicesConfig(settings: { get(key: string): string | undefined }): ServicesConfig {
  const text = (key: string) => settings.get(key) ?? ''
  const cache = text('mapCache')
  return {
    offline: text('offline').toLowerCase() === 'true',
    mapCache: cache === 'ServerOnly' || cache === 'CacheOnly' ? cache : 'ServerAndCache',
    customUrl: text('map_custom_url'),
    wmsUrl: text('WMSserver'), wmsLayer: text('WMSLayer'), wmtsUrl: text('WMSTserver'), wmtsLayer: text('wmts_layer_id'),
    mapboxKey: text('MapBoxAPIKey'), mapboxStyleUrl: text('MapBoxURL'),
    imageryFolder: text('GDALImageDir'), imageryOpacity: opacity(text('gdal_opacity')),
    elevationFolders: text('elevation_folders').split('\n').filter(Boolean),
    sitlDir: text('sitl_dir'),
  }
}
