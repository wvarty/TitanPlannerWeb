/** The system the browser is on, by Node's name for it. */
export function system(agent = navigator.userAgent): 'darwin' | 'win32' | 'linux' {
  return /Windows/.test(agent) ? 'win32' : /Mac OS X|Macintosh/.test(agent) ? 'darwin' : 'linux'
}
