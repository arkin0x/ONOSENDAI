/**
 * wellCode.test.ts - each well's four-digit code (lib/wildWells/wellCode.ts): worked out the same from the same id every
 * time, four uppercase hex digits, a nearer copy's its original's, a placed well's from its event id.
 */

import { describe, expect, it } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import { CODE_DIGITS, placedCode, wildCode } from '../wellCode'
import { TIERS, wellOf, recentred, T0_MS, type WildWell } from '../wildWells'

function someWells(n: number): WildWell[] {
  const out: WildWell[] = []
  const t = BigInt(TIERS[0].n)
  for (let i = 0; out.length < n && i < 200000; i++) {
    const w = wellOf(0, (500_000n + BigInt(i)) << t, 91n << t, (700_000n + BigInt(i % 11)) << t, 0)
    if (w) out.push(w)
  }
  return out
}

describe('a wild well\'s code', () => {
  it('four uppercase hex digits, the same every time from the same id', () => {
    for (const w of someWells(20)) {
      const c = wildCode(w.id)
      expect(c).toMatch(/^[0-9A-F]{4}$/)
      expect(c.length).toBe(CODE_DIGITS)
      expect(wildCode(w.id)).toBe(c)
    }
  })

  it('the first two bytes of the SHA-256 of its id: any client works out the same code', () => {
    const id = '12:4096045056,1392640,8192045056:0'
    const d = sha256(new TextEncoder().encode(id))
    expect(wildCode(id)).toBe(((d[0] << 8) | d[1]).toString(16).toUpperCase().padStart(4, '0'))
    // Pinned, so a change of how it is worked out shows here.
    expect(wildCode('a')).toBe('CA97')
  })

  it('a nearer copy has its original\'s code', () => {
    const w = someWells(1)[0]
    const copy = recentred(w, 10n ** 12n, 10n ** 12n, 10n ** 12n, T0_MS)
    expect(copy.id).not.toBe(w.id)
    expect(wildCode(copy.id)).toBe(wildCode(w.id))
  })

  it('different wells mostly have different codes', () => {
    const codes = someWells(40).map((w) => wildCode(w.id))
    expect(new Set(codes).size).toBeGreaterThanOrEqual(38)
  })
})

describe('a placed well\'s code', () => {
  it('the first four hex digits of the id of the event that placed it, uppercase', () => {
    expect(placedCode('1a2b3c' + '0'.repeat(58))).toBe('1A2B')
    expect(placedCode('ffff')).toBe('FFFF')
  })
})
