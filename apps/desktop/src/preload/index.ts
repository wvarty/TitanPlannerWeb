// The page gets no object from here. It asks for its ports once it listens, and they are handed to it as a message.
import { ipcRenderer, webUtils } from 'electron'

window.addEventListener('message', (e) => {
  if (e.source === window && e.data === 'tgcs:ready') ipcRenderer.send('tgcs:ready')
})
ipcRenderer.on('tgcs:port', (e, message: object) => window.postMessage({ ...message, type: 'tgcs:port' }, location.origin, e.ports as unknown as MessagePort[]))
// a page is not given the path of a file dropped on it; what is done with it is the page's business (ui/src/shell/files.ts)
window.addEventListener('drop', (e) => {
  const paths = [...(e.dataTransfer?.files ?? [])].map((f) => webUtils.getPathForFile(f)).filter(Boolean)
  if (paths.length) window.postMessage({ type: 'tgcs:files', paths }, location.origin)
}, true)
ipcRenderer.on('tgcs:down', (_e, message: object) => window.postMessage({ ...message, type: 'tgcs:down' }, location.origin))
