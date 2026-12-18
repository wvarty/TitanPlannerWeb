import { describe, expect, it } from 'vitest'
import { parseCommandLine } from '../../src/link/command-line.ts'

const files = new Set(['/logs/a flight.tlog', 'C:\\logs\\b.bin'])
const parse = (...args: string[]) => parseCommandLine(args, (a) => (files.has(a) ? a : undefined))

describe('the command line', () => {
  it('takes TP\'s options, with a dash, two or a slash', () => {
    expect(parse('-port', 'COM7', '-baud', '115200')).toEqual({ port: 'COM7', baud: '115200' })
    expect(parse('/port', 'TCP', '--baud', '0')).toEqual({ port: 'TCP', baud: '0' })
    expect(parse('--port=UDP')).toEqual({ port: 'UDP' })
  })
  it('takes a file by itself, whose path may begin with a slash', () => {
    expect(parse('/logs/a flight.tlog')).toEqual({ file: '/logs/a flight.tlog' })
    expect(parse('C:\\logs\\b.bin', '-port', '/dev/ttyACM0')).toEqual({ file: 'C:\\logs\\b.bin', port: '/dev/ttyACM0' })
  })
  it('leaves what is not for it, and an option without a value', () => {
    expect(parse('--no-sandbox', '--allow-file-access-from-files', '/logs/a flight.tlog')).toEqual({ file: '/logs/a flight.tlog' })
    expect(parse('-nothing', 'COM7', '/gone.tlog', '-port')).toEqual({})
  })
})
