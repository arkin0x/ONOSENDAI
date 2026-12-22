import { describe, expect, it } from 'vitest'
import { coordToHex, coordToXyz, hexToCoord, xyzToCoord } from 'cyberspace-core'
import { xyzOfHex } from '../coordFast'

/** What cyberspace-core reads from the same hex: the answer xyzOfHex must give, bit for bit. */
const slow = (hex: string) => {
  const { x, y, z, plane } = coordToXyz(hexToCoord(hex))
  return { x, y, z, plane }
}

/** A deterministic stream of 64-hex coordinates (xorshift), so a failure names the same one every run. */
function* randomHex(n: number): Generator<string> {
  let s = 0x9e3779b9
  const next = (): number => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s >>> 0 }
  for (let k = 0; k < n; k++) {
    let h = ''
    for (let w = 0; w < 8; w++) h += next().toString(16).padStart(8, '0')
    yield h
  }
}

describe('coordFast: a coordinate read a character at a time is exactly what coordToXyz reads', () => {
  it('each of the 256 bits alone lands on the same axis bit (or the plane)', () => {
    for (let k = 0; k < 256; k++) {
      const hex = coordToHex(1n << BigInt(k))
      expect(xyzOfHex(hex), `bit ${k}`).toEqual(slow(hex))
    }
  })

  it('all zeros, all ones, and 5,000 random coordinates', () => {
    for (const hex of ['0'.repeat(64), 'f'.repeat(64), ...randomHex(5000)]) expect(xyzOfHex(hex), hex).toEqual(slow(hex))
  })

  it('round trips the spec layout: x, y, z and plane in, the same out', () => {
    const cases: Array<[bigint, bigint, bigint, 0 | 1]> = [
      [0n, 0n, 0n, 0],
      [(1n << 85n) - 1n, 0n, 1n, 1],
      [1n << 84n, (1n << 84n) + 12345n, (1n << 84n) - 6789n, 0],
      [123456789012345678901234n, 987654321098765432109876n, 5n, 1],
    ]
    for (const [x, y, z, plane] of cases) expect(xyzOfHex(coordToHex(xyzToCoord(x, y, z, plane)))).toEqual({ x, y, z, plane })
  })

  it('upper case reads the same; anything not exactly 64 hex characters is left to the slow way', () => {
    const [hex] = [...randomHex(1)]
    expect(xyzOfHex(hex.toUpperCase())).toEqual(slow(hex))
    expect(xyzOfHex(hex.slice(1))).toBeNull()
    expect(xyzOfHex(`0x${hex.slice(2)}`)).toBeNull()
    expect(xyzOfHex(`${hex.slice(0, 63)}g`)).toBeNull()
    expect(xyzOfHex('')).toBeNull()
  })
})
