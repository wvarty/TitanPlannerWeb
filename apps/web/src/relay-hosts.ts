/**
 * Servers that don't let pages of other sites read what they send (they send no Access-Control-Allow-Origin). The server this app
 * comes from asks them instead, at /relay/<host>/<path>: scripts/relay.ts. Only these, so that it is no way to anywhere else.
 */
export const relayHosts: Readonly<Record<string, 'https' | 'http'>> = {
  'terrain.ardupilot.org': 'https',
  'firmware.ardupilot.org': 'https',
  // lets a page read some of its files, and not those for one version of the firmware
  'autotest.ardupilot.org': 'https',
  'firmware.cubepilot.org': 'https',
  'files.rfdesign.com.au': 'http',
  'github.com': 'https',
  'maps.google.com': 'https',
  'www.bing.com': 'https',
  'opendata.adsb.fi': 'https',
  'tfr.faa.gov': 'https',
  'esua.cad.gov.hk': 'https',
}
/** On each answer the relay gives: a server without one may answer anything with its start page. */
export const relayMark = 'X-TGCS-Relay'
