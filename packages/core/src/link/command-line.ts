/** MainV2.cs ProcessCommandLine. What TP can be told as it is started; the rest is Chromium's and is left alone. */
export const launchOptions = ['file', 'port', 'baud', 'script', 'joy', 'type', 'rtk', 'cam', 'gstream'] as const
export type LaunchOption = (typeof launchOptions)[number]
export type LaunchRequest = Partial<Record<LaunchOption, string>>

/**
 * `-port COM7 -baud 115200`, with one dash, two or a slash; and a file by itself, as when a document is opened with the app.
 * `fileOf` gives the whole path of a file that is there.
 */
export function parseCommandLine(args: readonly string[], fileOf: (arg: string) => string | undefined): LaunchRequest {
  const out: LaunchRequest = {}
  let waiting: LaunchOption | undefined
  for (const arg of args) {
    if (waiting) {
      out[waiting] = waiting === 'file' || waiting === 'script' ? fileOf(arg) ?? arg : arg
      waiting = undefined
      continue
    }
    // on macOS and Linux a path begins with a slash too
    const file = arg.startsWith('-') ? undefined : fileOf(arg)
    if (file !== undefined) {
      out.file = file
      continue
    }
    const [, name, value] = /^(?:--?|\/)([a-z]+)(?:=(.*))?$/i.exec(arg) ?? []
    const option = launchOptions.find((o) => o === name?.toLowerCase())
    if (!option) continue
    if (value === undefined) waiting = option
    else out[option] = value
  }
  return out
}
