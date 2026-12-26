/** Folders and files in memory, as much of them as files.ts uses: for a page that came by http, which the browser gives no storage, and for the tests. */
type Entry = MemoryFile | MemoryFolder
const no = (name: string) => new DOMException(name, name)

export class MemoryFile {
  readonly kind = 'file'
  readonly name: string
  /** the one copy there is: a File made anew for each reader would copy all of it */
  #file: File
  constructor(name: string, data: Uint8Array = new Uint8Array()) {
    this.name = name
    this.#file = new File([data as Uint8Array<ArrayBuffer>], name)
  }
  getFile = async () => this.#file
  createWritable = async ({ keepExistingData = false } = {}) => {
    let bytes = keepExistingData ? new Uint8Array(await this.#file.arrayBuffer()) : new Uint8Array()
    let size = bytes.length, at = 0
    const put = (b: Uint8Array, to: number) => {
      const end = to + b.length
      if (end > bytes.length) {
        // room for more than this: a log is written in many small pieces
        const all = new Uint8Array(size === 0 ? end : Math.max(end, bytes.length * 2))
        all.set(bytes.subarray(0, size))
        bytes = all
      }
      bytes.set(b, to)
      size = Math.max(size, end)
      at = end
    }
    return {
      seek: async (to: number) => void (at = to),
      write: async (d: Uint8Array | Blob | { position: number; data: Uint8Array }) => {
        if (d instanceof Blob) put(new Uint8Array(await d.arrayBuffer()), at)
        else if (d instanceof Uint8Array) put(d, at)
        else put(d.data, d.position)
      },
      close: async () => void (this.#file = new File([bytes.subarray(0, size)], this.name)),
      abort: async () => undefined,
    }
  }
}
export class MemoryFolder {
  readonly kind = 'directory'
  readonly name: string
  readonly all = new Map<string, Entry>()
  constructor(name = '') { this.name = name }
  #get<T extends Entry>(name: string, create: boolean | undefined, make: new (name: string) => T): T {
    let e = this.all.get(name)
    if (!e) {
      if (!create) throw no('NotFoundError')
      this.all.set(name, (e = new make(name)))
    }
    if (!(e instanceof make)) throw no('TypeMismatchError')
    return e
  }
  getFileHandle = async (name: string, o?: { create?: boolean }) => this.#get(name, o?.create, MemoryFile)
  getDirectoryHandle = async (name: string, o?: { create?: boolean }) => this.#get(name, o?.create, MemoryFolder)
  removeEntry = async (name: string, o?: { recursive?: boolean }) => {
    const e = this.all.get(name)
    if (!e) throw no('NotFoundError')
    if (e instanceof MemoryFolder && e.all.size && !o?.recursive) throw no('InvalidModificationError')
    this.all.delete(name)
  }
  async *entries() { yield* this.all }
  async *values() { yield* this.all.values() }
}
export const asFolder = (f: MemoryFolder) => f as unknown as FileSystemDirectoryHandle
