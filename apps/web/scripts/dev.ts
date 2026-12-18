// Vite serves the app for a browser and updates it as its files change.
import { createServer } from 'vite'
import { config } from './vite.ts'

const server = await createServer({ ...config, logLevel: 'info', server: { port: Number(process.env['PORT'] ?? 5180), host: 'localhost' } })
await server.listen()
server.printUrls()
