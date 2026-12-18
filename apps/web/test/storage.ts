/** The browser's folders and files, in memory: as much of them as src/files.ts uses, as a page has them. */
type Entry = FakeFile | FakeFolder
const no = (name: string) => new DOMException(name, name)

export class FakeFile {
  readonly kind = 'file'
  readonly name: string
  data: Uint8Array<ArrayBuffer>
  constructor(name: string, data: Uint8Array = new Uint8Array()) {
    this.name = name
    this.data = Uint8Array.from(data)
  }
  getFile = async () => new File([this.data], this.name)
  createWritable = async ({ keepExistingData = false } = {}) => {
    let next = keepExistingData ? this.data : new Uint8Array(), at = 0
    const put = (b: Uint8Array, to: number) => {
      const all = new Uint8Array(Math.max(next.length, to + b.length))
      all.set(next)
      all.set(b, to)
      next = all
      at = to + b.length
    }
    return {
      seek: async (to: number) => void (at = to),
      write: async (d: Uint8Array | Blob | { position: number; data: Uint8Array }) => {
        if (d instanceof Blob) put(new Uint8Array(await d.arrayBuffer()), at)
        else if (d instanceof Uint8Array) put(d, at)
        else put(d.data, d.position)
      },
      close: async () => void (this.data = next),
      abort: async () => undefined,
    }
  }
}
export class FakeFolder {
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
  getFileHandle = async (name: string, o?: { create?: boolean }) => this.#get(name, o?.create, FakeFile)
  getDirectoryHandle = async (name: string, o?: { create?: boolean }) => this.#get(name, o?.create, FakeFolder)
  removeEntry = async (name: string, o?: { recursive?: boolean }) => {
    const e = this.all.get(name)
    if (!e) throw no('NotFoundError')
    if (e instanceof FakeFolder && e.all.size && !o?.recursive) throw no('InvalidModificationError')
    this.all.delete(name)
  }
  async *entries() { yield* this.all }
  async *values() { yield* this.all.values() }
}
export const asFolder = (f: FakeFolder) => f as unknown as FileSystemDirectoryHandle
