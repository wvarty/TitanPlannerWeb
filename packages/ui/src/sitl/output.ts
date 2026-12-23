// A swarm's vehicles print into one list, each line after its number: "3: ArduCopter V4.6.0".
const LINE = /^(\d+): /
/** The numbers of those that printed; none for a vehicle alone. */
export const vehiclesIn = (output: readonly string[]): number[] => [...new Set(output.flatMap((l) => LINE.exec(l)?.[1] ?? []).map(Number))].sort((a, b) => a - b)
/** One vehicle's lines without its number, or all of them for 0. */
export const outputOf = (output: readonly string[], vehicle: number): readonly string[] =>
  vehicle === 0 ? output : output.filter((l) => l.startsWith(`${vehicle}: `)).map((l) => l.slice(`${vehicle}: `.length))
