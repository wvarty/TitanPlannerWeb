type Done = (e: Error | null, r?: unknown) => void
export const promisify = (f: (...args: never[]) => void) => (...args: unknown[]): Promise<unknown> =>
  new Promise((resolve, reject) => {
    ;(f as (...a: unknown[]) => void)(...args, ((e, r) => (e ? reject(e) : resolve(r))) satisfies Done)
  })
