import { portOf, type FlashingMessage, type ServicesPort } from '../shared/ports.ts'
import { own, servicesFlash, startLinkHost, stopLinkHost, videoFrom } from './host.ts'

own.onFlashing = (flashing) => process.parentPort.postMessage({ flashing } satisfies FlashingMessage)
process.parentPort.on('message', ({ data, ports: [port] }) => {
  if (data && 'flashing' in (data as object)) return servicesFlash((data as FlashingMessage).flashing)
  // without a port it is main's request to end: the links are closed, and their logs
  if (!port) return void stopLinkHost().finally(() => process.exit(0))
  if (data && 'services' in (data as ServicesPort)) return videoFrom(portOf(port))
  const server = startLinkHost(portOf(port))
  port.on('close', () => server.close())
})
