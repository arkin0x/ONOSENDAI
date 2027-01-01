import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Mesh, ShaderMaterial } from 'three'
import type { UndertowBody, UndertowShow } from '../body'

/** A canvas that takes any drawing and draws nothing: the model's pictures are not what is checked here. */
const pen: unknown = new Proxy(function () { /* nothing */ }, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : pen), set: () => true, apply: () => pen })
const had = (globalThis as { document?: unknown }).document
let build: (o?: { lite?: boolean; seat?: boolean }) => UndertowBody

beforeAll(async () => {
  ;(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => pen, style: {} }) }
  build = (await import('../body')).buildUndertowBody
})
afterAll(() => { (globalThis as { document?: unknown }).document = had })

const at: UndertowShow = { brakeL: 0, brakeR: 0, squeeze: 0, accel: 0, speed: 200, top: 256, lip: 0, lipSide: 0, clock: 10, float: 0.9, impact: 0, landedAt: -Infinity, rideClock: 5, scrape: 0, scrapeSide: 0 }
const sparksOf = (b: UndertowBody): Mesh => b.group.children.find((c) => c.name === 'sparks') as Mesh
const flashOf = (b: UndertowBody): number => (((b.group.children.find((c) => c.name === 'field')!.children.find((c) => c.name === 'fieldPool') as Mesh).material as ShaderMaterial).uniforms.uFlash.value as number)
const names = (b: UndertowBody): string[] => { const out: string[] = []; b.group.traverse((c) => { if ((c as Mesh).isMesh) out.push(c.name) }); return out }

describe('UNDERTOW body: a landing and a scrape', () => {
  it('adds one draw for the sparks, from the seat and from outside, and none on the light craft', () => {
    for (const seat of [false, true]) {
      const b = build({ seat })
      expect(names(b).filter((n) => n === 'sparks')).toHaveLength(1)
      expect(sparksOf(b).frustumCulled).toBe(false)
      b.dispose()
    }
    const lite = build({ lite: true })
    expect(names(lite)).not.toContain('sparks')
    lite.dispose()
  })

  it('bursts once when it lands, by how hard, and the flash fades on the frame clock while the ride is held', () => {
    const b = build()
    b.live(at)
    expect(sparksOf(b).visible).toBe(false)
    // the frames' pose: impact 1, landedAt the ride's clock, the ride held
    b.live({ ...at, clock: 10.016, impact: 1, landedAt: 5 })
    expect(sparksOf(b).visible).toBe(true)
    const flash = flashOf(b)
    expect(flash).toBeGreaterThan(0.8)
    // held: the same numbers again never burst again, and the flash fades
    for (let k = 2; k < 40; k++) b.live({ ...at, clock: 10 + k * 0.016, impact: 1, landedAt: 5 })
    expect(flashOf(b)).toBeLessThan(0.05)
    for (let k = 40; k < 160; k++) b.live({ ...at, clock: 10 + k * 0.016, impact: 1, landedAt: 5 })
    expect(sparksOf(b).visible).toBe(false)
    // a gentle touchdown: next to nothing
    b.live({ ...at, clock: 13, impact: 0.03, landedAt: 6, rideClock: 6 })
    expect(sparksOf(b).visible).toBe(false)
    expect(flashOf(b)).toBeLessThan(0.05)
    // an old landing found late (the craft was not drawn while it happened): nothing
    b.live({ ...at, clock: 14, impact: 1, landedAt: 7, rideClock: 9 })
    expect(sparksOf(b).visible).toBe(false)
    b.dispose()
  })

  it('streams sparks while a wall is scraped, the ride held or not, and the lip as a small scrape', () => {
    const b = build({ seat: true })
    b.live(at)
    for (let k = 1; k < 10; k++) b.live({ ...at, speed: 0, clock: 10 + k * 0.016, scrape: 1, scrapeSide: 1 })
    expect(sparksOf(b).visible).toBe(true)
    for (let k = 10; k < 120; k++) b.live({ ...at, clock: 10 + k * 0.016 })
    expect(sparksOf(b).visible).toBe(false)
    for (let k = 120; k < 140; k++) b.live({ ...at, clock: 10 + k * 0.016, lip: 1, lipSide: -1 })
    expect(sparksOf(b).visible).toBe(true)
    b.live({ ...at, clock: NaN, impact: NaN, landedAt: NaN, rideClock: NaN, scrape: NaN, scrapeSide: NaN, float: NaN })
    b.dispose()
  })

  it('keeps the hood its detail from the seat: the lamps, their beds and rails, the panels and seams', () => {
    const b = build({ seat: true })
    const n = names(b)
    for (const k of ['speed', 'intake', 'chrome', 'steel', 'dark', 'paint']) expect(n).toContain(k)
    b.dispose()
  })
})
