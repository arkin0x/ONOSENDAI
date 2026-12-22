import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { WORLD_FONT } from '../font'
import { GLYPHS, WORLD_GLYPHS, decodeText, easeOutCubic, hash01, scrambleOffset, seedOf } from '../decode'

describe('decodeText', () => {
  const target = 'THE SKY ABOVE THE PORT'
  const seed = seedOf('bag-1')

  it('is fully resolved at t = 1 and keeps the shape of the message at t = 0', () => {
    expect(decodeText(target, 1, seed, 0)).toBe(target)
    const start = decodeText(target, 0, seed, 0)
    expect(start).toHaveLength(target.length)
    expect(start).not.toBe(target)
    for (let i = 0; i < target.length; i++) if (target[i] === ' ') expect(start[i]).toBe(' ')
  })

  it('never un-resolves a character as t grows', () => {
    let resolved = new Set<number>()
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const s = decodeText(target, t, seed, 3)
      const now = new Set<number>()
      for (let i = 0; i < target.length; i++) if (s[i] === target[i] && target[i] !== ' ') now.add(i)
      for (const i of resolved) expect(now.has(i)).toBe(true)
      resolved = now
    }
    expect(resolved.size).toBe(target.replace(/\s/g, '').length)
  })

  it('changes its unresolved glyphs from frame to frame', () => {
    expect(decodeText(target, 0, seed, 1)).not.toBe(decodeText(target, 0, seed, 2))
  })
})

describe('hashes and easing', () => {
  it('hash01 is deterministic and in range; seedOf differs by key', () => {
    expect(hash01(7, 1)).toBe(hash01(7, 1))
    for (let i = 0; i < 200; i++) { const v = hash01(i, 99); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1) }
    expect(seedOf('a')).not.toBe(seedOf('b'))
  })

  it('easeOutCubic is clamped and monotonic', () => {
    expect(easeOutCubic(-1)).toBe(0)
    expect(easeOutCubic(2)).toBe(1)
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5)
  })

  it('scrambleOffset stays within the extent', () => {
    for (let i = 0; i < 50; i++) for (const v of scrambleOffset(i, 5, 8)) expect(Math.abs(v)).toBeLessThanOrEqual(8)
  })
})

/** Every character a WOFF font has a glyph for, by its cmap tables (formats 4 and 12). */
function charsOf(font: Buffer): Set<number> {
  const out = new Set<number>()
  for (let i = 0; i < font.readUInt16BE(12); i++) {
    const e = 44 + 20 * i
    if (font.toString('latin1', e, e + 4) !== 'cmap') continue
    const [at, packed, size] = [font.readUInt32BE(e + 4), font.readUInt32BE(e + 8), font.readUInt32BE(e + 12)]
    const raw = font.subarray(at, at + packed)
    const t = packed < size ? inflateSync(raw) : raw
    for (let k = 0; k < t.readUInt16BE(2); k++) {
      const s = t.subarray(t.readUInt32BE(8 + 8 * k))
      if (s.readUInt16BE(0) === 12) for (let g = 0; g < s.readUInt32BE(12); g++) for (let c = s.readUInt32BE(16 + 12 * g); c <= s.readUInt32BE(20 + 12 * g); c++) out.add(c)
      if (s.readUInt16BE(0) === 4) {
        const n = s.readUInt16BE(6) / 2
        for (let g = 0; g < n; g++) for (let c = s.readUInt16BE(16 + 2 * n + 2 * g); c <= s.readUInt16BE(14 + 2 * g); c++) out.add(c)
      }
    }
  }
  return out
}

describe('a text decoding in the scene (2026-12-22)', () => {
  it('scrambles only through letters the scene font has, so no font is ever fetched for it', () => {
    const has = charsOf(readFileSync(`public${WORLD_FONT}`))
    expect([...GLYPHS].some((c) => !has.has(c.codePointAt(0)!))).toBe(true)
    for (let frame = 0; frame < 40; frame++) for (const c of decodeText('8 Hullplate', frame / 40, 1, frame, WORLD_GLYPHS)) expect(has.has(c.codePointAt(0)!)).toBe(true)
  })
})
