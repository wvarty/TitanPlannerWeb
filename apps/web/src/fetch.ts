import { relayHosts, relayMark } from './relay-hosts.ts'

/** Set by the browser alone; asking for others makes it ask the server for leave first, which those of map tiles don't give. */
const unwanted = ['user-agent', 'referer']

/** `fetch` for code that was written for Node: other sites are asked directly where they allow it, and by the relay where not. */
export function webFetch(fetch: typeof globalThis.fetch, at: { origin: string; protocol: string }): typeof globalThis.fetch {
  return async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input, at.origin)
    const headers = new Headers(init.headers)
    for (const h of unwanted) headers.delete(h)
    if (url.origin === at.origin) return fetch(url, { ...init, headers })
    const relayed = Object.hasOwn(relayHosts, url.hostname)
    // a page that came by https may ask nothing by http
    if (at.protocol === 'https:' && url.protocol === 'http:') url.protocol = 'https:'
    try {
      const r = await fetch(relayed ? `${at.origin}/relay/${url.host}${url.pathname}${url.search}` : url, { ...init, headers })
      if (relayed && !r.headers.has(relayMark)) throw new Error(`${url.host} can't be read from a browser, and the server of this page has no relay for it`)
      return r
    } catch (e) {
      // the browser says no more than "Failed to fetch"
      if (e instanceof TypeError) throw new TypeError(`${url.host} could not be reached, or does not let a browser read from it`, { cause: e })
      throw e
    }
  }
}
