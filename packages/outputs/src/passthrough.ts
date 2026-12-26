/** A TCP port in front of the vehicle's GPS. TP temp.cs but_gpspassthrough_Click ("GPS Serial Passthrough"). */
import { createServer, type Socket } from 'node:net'
import type { passthroughMethods } from '@tgcs/core/api/passthrough.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import { SERIAL_CONTROL_DEV } from '@tgcs/core/mavlink/index.ts'
import { MavlinkPort } from '@tgcs/core/sik/mavlink-port.ts'

export const passthrough: FeatureFactory<typeof passthroughMethods> = (ctx) => {
  let running = false
  return {
    handlers: {
      async 'passthrough.run'({ vehicle, port, everywhere }, { signal, progress }) {
        if (running) throw new Error('The GPS is passed on already.')
        const gps = new MavlinkPort(...ctx.at(vehicle), SERIAL_CONTROL_DEV.GPS1)
        const clients = new Set<Socket>()
        const server = createServer()
        // one after another, or the pieces of two would mix
        let writing = Promise.resolve()
        let toGps = 0, fromGps = 0
        const say = () => progress({ port, clients: clients.size, toGps, fromGps })
        running = true
        let timer: ReturnType<typeof setInterval> | undefined
        try {
          await new Promise<void>((resolve, reject) => {
            signal.throwIfAborted()
            signal.addEventListener('abort', () => resolve(), { once: true })
            server.on('error', (e: NodeJS.ErrnoException) => reject(new Error(
              e.code === 'EADDRINUSE' ? `Another program has TCP port ${port}.` : e.code === 'EACCES' ? `This computer keeps ports below 1024 for its own services. Use another, such as 5000.` : e.message)))
            server.on('connection', (c) => {
              clients.add(c)
              c.setNoDelay(true)
              c.on('data', (d) => {
                toGps += d.length
                writing = writing.then(() => gps.write(d)).catch(() => undefined)
              })
              c.on('error', () => undefined)
              c.on('close', () => {
                clients.delete(c)
                say()
              })
              say()
            })
            // the GPS is asked only once the port is there
            server.listen(port, everywhere ? undefined : '127.0.0.1', () => {
              try {
                gps.open((d) => {
                  fromGps += d.length
                  for (const c of clients) c.write(d)
                }, reject)
              } catch (e) {
                reject(e as Error)
              }
              say()
              timer = setInterval(say, 1000)
            })
          })
        } finally {
          running = false
          clearInterval(timer)
          await gps.close()
          for (const c of clients) c.destroy()
          server.close()
        }
      },
    },
  }
}
