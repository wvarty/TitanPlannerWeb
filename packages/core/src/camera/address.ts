/** Where a camera's definition file is. TP CameraDefinitionLoader.cs */
export interface FtpAddress { system: number; component: number; path: string }

export const isFtpUri = (uri: string): boolean => /^(mftp|mavftp):\/\//i.test(uri)

/** `mftp://[;comp=N]/path` or `mavftp://system:component/path`; without either it is the camera's own. */
export function parseFtpAddress(uri: string, system: number, component: number): FtpAddress {
  const m = /^(mftp|mavftp):\/\/(.*)$/i.exec(uri)
  if (!m) throw new TypeError('Invalid MAVFTP definition URI')
  let path = m[2]!
  const int = (text: string, max: number) => {
    const n = /^\d+$/.test(text) ? Number(text) : NaN
    if (!(n <= max)) throw new TypeError('Invalid MAVFTP address')
    return n
  }
  if (m[1]!.toLowerCase() === 'mftp') {
    const selector = /^\/?\[;comp=(\d+)\]/.exec(path)
    if (selector) {
      component = int(selector[1]!, 255)
      path = path.slice(selector[0].length)
    } else if (/^\/*\[/.test(path)) throw new TypeError('Invalid MAVFTP component selector')
  } else if (!path.startsWith('/')) {
    const slash = path.indexOf('/')
    if (slash < 0) throw new TypeError('Missing MAVFTP filename')
    const target = path.slice(0, slash).split(':')
    if (target.length !== 2) throw new TypeError('Invalid MAVFTP address')
    system = int(target[0]!, 0xffffffff)
    component = int(target[1]!, 255)
    path = path.slice(slash)
  }
  try {
    path = decodeURIComponent(`/${path.replace(/^\/+/, '')}`)
  } catch { /* a % that is only that */ }
  if (system === 0 || component === 0 || path === '/' || path.includes('\0') || new TextEncoder().encode(path).length > 238) throw new TypeError('Invalid MAVFTP address or filename')
  return { system, component, path }
}
