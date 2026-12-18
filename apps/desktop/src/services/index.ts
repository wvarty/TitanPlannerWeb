import { portOf, type FlashingMessage, type TileReply, type ToServices } from '../shared/ports.ts'
import { configure, getTile, onFlashing, startServices, stop } from './host.ts'

onFlashing((flashing) => process.parentPort.postMessage({ flashing } satisfies FlashingMessage))
process.parentPort.on('message', ({ data, ports: [port] }) => {
  if (port) {
    const server = startServices(portOf(port))
    port.on('close', () => server.close())
    return
  }
  const message = data as ToServices
  if ('stop' in message) void stop().finally(() => process.exit(0))
  else if ('configure' in message) configure(message.configure)
  else {
    const { tile, provider, z, x, y } = message
    const reply = (r: Omit<TileReply, 'tile'>) => process.parentPort.postMessage({ tile, ...r } satisfies TileReply)
    getTile(provider, z, x, y).then((found) => reply({ found }), (e: unknown) => reply({ error: String(e) }))
  }
})
