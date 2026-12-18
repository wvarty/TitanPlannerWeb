// The page gets no object from here. It asks for its ports once it listens, and they are handed to it as a message.
import { ipcRenderer, webUtils } from 'electron'

window.addEventListener('message', (e) => {
  if (e.source === window && e.data === 'tpn:ready') ipcRenderer.send('tpn:ready')
})
ipcRenderer.on('tpn:port', (e, message: object) => window.postMessage({ ...message, type: 'tpn:port' }, location.origin, e.ports as unknown as MessagePort[]))
// a page is not given the path of a file dropped on it; what is done with it is the page's business (ui/src/shell/files.ts)
window.addEventListener('drop', (e) => {
  const paths = [...(e.dataTransfer?.files ?? [])].map((f) => webUtils.getPathForFile(f)).filter(Boolean)
  if (paths.length) window.postMessage({ type: 'tpn:files', paths }, location.origin)
}, true)
ipcRenderer.on('tpn:down', (_e, message: object) => window.postMessage({ ...message, type: 'tpn:down' }, location.origin))
