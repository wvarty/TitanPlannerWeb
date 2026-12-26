import { fileAt } from '../files.ts'

const PIECE = 1 << 20
/** The lines of a file, read a piece at a time. */
export async function* createInterface({ input }: { input: { path: string; encoding: string; signal: AbortSignal | undefined } }): AsyncGenerator<string> {
  const file = await fileAt(input.path)
  const decoder = new TextDecoder(input.encoding)
  let rest = ''
  for (let at = 0; at < file.size; at += PIECE) {
    input.signal?.throwIfAborted()
    const lines = (rest + decoder.decode(await file.slice(at, at + PIECE).arrayBuffer(), { stream: true })).split(/\r?\n/)
    rest = lines.pop()!
    yield* lines
  }
  if (rest) yield rest
}
