import { expect, it } from 'vitest'
import { fromWire, toWire } from '../src/rpc/wire.ts'
import { hex, hmac, joinLink, readJoinLink, Sealer, words } from '../src/share/session.ts'

it('carries what a message port would', () => {
  const all = { a: 1n << 63n, b: [NaN, Infinity, -Infinity, -0, 1.5], c: undefined, d: null, e: Uint8Array.from({ length: 20000 }, (_, i) => i), f: new Date(7), g: new Map([[1, { x: undefined }]]), h: new Set(['ü']), i: { $tpn: 'b', v: 3 } }
  expect(fromWire(toWire(all))).toEqual(all)
  expect(Object.keys(fromWire(toWire(all)) as object)).toContain('c')
  expect(() => toWire({ f: () => 1 })).toThrow()
})
it('signs as RFC 4231 has it', () => {
  const t = new TextEncoder()
  expect(hex(hmac(t.encode('Jefe'), t.encode('what do ya want for nothing?')))).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843')
  expect(hex(hmac(new Uint8Array(131).fill(0xaa), t.encode('Test Using Larger Than Block-Size Key - Hash Key First')))).toBe('60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54')
})
it('opens only the next message of the same connection and direction', () => {
  const key = new Uint8Array(32).fill(1), up = new Sealer(key, 'up', 'a', 'b'), there = new Sealer(key, 'up', 'a', 'b')
  const one = up.seal('one'), two = up.seal('two')
  expect(there.open(one)).toBe('one')
  expect(() => there.open(one)).toThrow()
  expect(() => new Sealer(key, 'down', 'a', 'b').open(one)).toThrow()
  expect(() => new Sealer(key, 'up', 'a', 'c').open(one)).toThrow()
  expect(there.open(two)).toBe('two')
})
it('reads the code it makes, and nothing else', () => {
  const code = { hosts: ['192.168.1.4', '10.0.0.2'], port: 14590, token: Uint8Array.from({ length: 16 }, (_, i) => i), name: 'Field & laptop' }
  expect(readJoinLink(joinLink(code))).toEqual(code)
  expect(words(code.token)).toMatch(/^[a-z]+ [a-z]+ \d\d$/)
  for (const t of ['', 'https://example.com', 'titanplanner://join?h=evil.example&p=1&t=00', joinLink({ ...code, port: 0 })]) expect(readJoinLink(t)).toBeUndefined()
})
