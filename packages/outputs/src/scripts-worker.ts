/** One script's own thread: Python (Pyodide, WebAssembly), which waits here while the link host does what it asks. */
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parentPort, receiveMessageOnPort, workerData, type MessagePort } from 'node:worker_threads'

export interface WorkerData { pyodide: string; prelude: string; path: string; text: string; flag: Int32Array; port: MessagePort }
const { pyodide, prelude, path, text, flag, port } = workerData as WorkerData
const main = parentPort!

/** Asks the link host and stands still until it has answered. */
function call(request: string): string {
  port.postMessage(request)
  for (;;) {
    const got = receiveMessageOnPort(port)
    if (got) return got.message as string
    Atomics.wait(flag, 0, 0)
    Atomics.store(flag, 0, 0)
  }
}
const decoder = new TextDecoder()
let sent = 0
const write = (bytes: Uint8Array): number => {
  main.postMessage({ out: decoder.decode(bytes, { stream: true }) })
  sent += bytes.length
  // one that only prints must not get ahead of the host
  if (sent > 65536) {
    sent = 0
    call('["flush",[]]')
  }
  return bytes.length
}

interface Pyodide {
  registerJsModule(name: string, m: object): void
  setStdout(o: { write(b: Uint8Array): number; isatty: boolean }): void
  setStderr(o: { write(b: Uint8Array): number; isatty: boolean }): void
  setStdin(o: { error: boolean }): void
  mountNodeFS(at: string, path: string): void
  runPython(code: string): unknown
  globals: { get(name: string): (...a: unknown[]) => unknown }
}
const { loadPyodide } = await import(pathToFileURL(join(pyodide, 'pyodide.mjs')).href) as { loadPyodide(o: object): Promise<Pyodide> }
const py = await loadPyodide({ indexURL: pyodide, packageCacheDir: pyodide, args: ['-u'] })
py.registerJsModule('titan_bridge', { call })
py.setStdout({ write, isatty: false })
py.setStderr({ write, isatty: false })
py.setStdin({ error: true })
// a script's own files: what it opens and imports stands beside it
py.mountNodeFS('/script', dirname(path))
py.runPython(prelude)
// last, as in TP: a script called datetime.py beside it does not stand in for Python's own
py.runPython('import os; sys.dont_write_bytecode = True; sys.path[:] = [p for p in sys.path if p] + ["/script"]; os.chdir("/script")')
main.postMessage({ started: true })
const error = py.globals.get('_run')(text, path)
main.postMessage({ done: true, error: typeof error === 'string' ? error : undefined })
