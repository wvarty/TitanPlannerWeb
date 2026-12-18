/** While a board or radio is written to, nothing else in this process opens a serial port: the board comes and goes as it restarts, and its port must be free. */
const closedBy = new Set<string>()
export const serialGate = {
  /** `by`: who is writing, as the link host and the services process may both be */
  set(by: string, closed: boolean): void {
    if (closed) closedBy.add(by)
    else closedBy.delete(by)
  },
  get closed(): boolean { return closedBy.size > 0 },
  check(): void {
    if (closedBy.size) throw new Error('A board or radio is being flashed. Serial ports can be opened when it is done.')
  },
}
