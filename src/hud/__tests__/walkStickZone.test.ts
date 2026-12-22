/**
 * walkStickZone.test.ts: the walk stick's touch area while the Voidsiren is raised and lowered (voidsiren.css): it goes
 * where the resting ring goes, at once. While it glided with the ring, a thumb put back within a quarter of a second
 * was not answered. Under real fingers: scripts/walkstick-check.mjs.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../../terrain/voidsiren/voidsiren.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ on: m[1].trim(), does: m[2] }))

describe('the stick while the Voidsiren is raised', () => {
  it('its touch area goes up with the resting ring', () => {
    const up = rules.filter((r) => /translate:[^;]*--stick-rise/.test(r.does))
    expect(up).toHaveLength(1)
    expect(up[0].on).toContain('.touchpad--mode-walk')
    expect(up[0].on).toContain('.walkstick')
  })
  it('the ring glides, the touch area never does', () => {
    const glides = rules.filter((r) => /transition:\s*(?!none)/.test(r.does)).map((r) => r.on)
    expect(glides.some((on) => on.includes('.touchpad--mode-walk'))).toBe(true)
    expect(glides.filter((on) => /\.walkstick(?![-_])/.test(on))).toEqual([])
  })
})
