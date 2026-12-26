import './missing.ts'
import { mount } from '@tgcs/ui'
import { startHost } from './host.ts'

/** Map tiles come by the service worker: the interface waits until it has this page. One that came by http has none, and its server answers. */
async function tiles(): Promise<void> {
  const workers = navigator.serviceWorker as ServiceWorkerContainer | undefined
  if (!workers) return
  await workers.register('/sw.js')
  const { active } = await workers.ready
  if (workers.controller) return
  const taken = new Promise((resolve) => workers.addEventListener('controllerchange', resolve, { once: true }))
  active?.postMessage('claim')
  await Promise.race([taken, new Promise((resolve) => setTimeout(resolve, 5000))])
}

const host = startHost()
await tiles().catch((e: unknown) => console.error('Map tiles are not available', e))
await mount(document.getElementById('root')!, host)
