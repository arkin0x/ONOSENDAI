import { describe, expect, it } from 'vitest'
import type { InstancedBufferGeometry } from 'three'
import { SPARK_POOL, buildSparks, type SparkPad } from '../sparks'
import { buildField } from '../field'

const PADS: SparkPad[] = [[2.05, -4.4, 0.27, 1.26], [-2.05, -4.4, 0.27, 1.26], [3, 3.6, 0.42, 1.93], [-3, 3.6, 0.42, 1.93]]
/** Dice that repeat. */
const dice = (): (() => number) => { let s = 12345; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296 } }
const fly = (sp: ReturnType<typeof buildSparks>, seconds: number, share = 1, scrape = 0, side = 0): void => { for (let t = 0; t < seconds; t += 1 / 60) sp.step(1 / 60, share, scrape, side) }

describe('UNDERTOW sparks', () => {
  it('is one draw over a fixed pool, and makes nothing new in flight', () => {
    const sp = buildSparks(PADS, { rand: dice() })
    const g = sp.mesh.geometry as InstancedBufferGeometry
    expect(g.instanceCount).toBe(SPARK_POOL)
    expect(sp.mesh.frustumCulled).toBe(false)
    expect(sp.mesh.visible).toBe(false)
    const arrays = ['aHead', 'aTail', 'aGlow'].map((k) => g.getAttribute(k).array)
    sp.burst(1, 1); fly(sp, 0.3, 1, 1, 1)
    expect(['aHead', 'aTail', 'aGlow'].map((k) => g.getAttribute(k).array)).toEqual(arrays)
    ;['aHead', 'aTail', 'aGlow'].forEach((k, i) => expect(g.getAttribute(k).array).toBe(arrays[i]))
    expect(sp.alive()).toBeLessThanOrEqual(SPARK_POOL)
    sp.dispose()
  })

  it('throws a spray by how hard the landing hit, and next to nothing for a gentle touchdown', () => {
    const count = (impact: number): number => { const sp = buildSparks(PADS, { rand: dice() }); sp.burst(impact, 1); const n = sp.alive(); sp.dispose(); return n }
    expect(count(0)).toBe(0)
    expect(count(0.02)).toBe(0)
    expect(count(0.1)).toBeLessThan(6)
    expect(count(0.5)).toBeGreaterThan(25)
    expect(count(1)).toBeGreaterThan(count(0.5) * 2)
    expect(count(1)).toBeLessThan(SPARK_POOL)
  })

  it('leaves them behind the craft, never under the course, and they burn out', () => {
    const sp = buildSparks(PADS, { rand: dice() })
    sp.burst(1, 1)
    expect(sp.mesh.visible).toBe(true)
    const z0 = mean(sp, 2)
    fly(sp, 0.25)
    expect(mean(sp, 2)).toBeGreaterThan(z0 + 6) // backward is +z
    for (let i = 0; i < SPARK_POOL; i++) expect(sp.at[i * 3 + 1]).toBeGreaterThanOrEqual(0)
    // some have hit the course and skid along it
    let down = 0
    for (let i = 0; i < SPARK_POOL; i++) if (sp.heat[i] > 0 && sp.at[i * 3 + 1] === 0) down++
    expect(down).toBeGreaterThan(0)
    const tails = (sp.mesh.geometry.getAttribute('aTail').array as Float32Array)
    for (let i = 0; i < SPARK_POOL; i++) expect(tails[i * 3 + 1]).toBeGreaterThanOrEqual(0)
    fly(sp, 1.5)
    expect(sp.alive()).toBe(0)
    expect(sp.mesh.visible).toBe(false)
    sp.dispose()
  })

  it('streams off the side that scrapes, more the harder, and stops when the wall is gone', () => {
    const sp = buildSparks(PADS, { rand: dice() })
    fly(sp, 0.2, 0.8, 1, 1)
    const hard = sp.alive()
    expect(hard).toBeGreaterThan(15)
    for (let i = 0; i < SPARK_POOL; i++) if (sp.heat[i] > 0.9) expect(sp.at[i * 3]).toBeGreaterThan(1.5)
    fly(sp, 1.2, 0.8, 0, 1)
    expect(sp.alive()).toBe(0)
    fly(sp, 0.2, 0.8, 0.15, -1)
    expect(sp.alive()).toBeGreaterThan(0)
    expect(sp.alive()).toBeLessThan(hard / 2)
    for (let i = 0; i < SPARK_POOL; i++) if (sp.heat[i] > 0.9) expect(sp.at[i * 3]).toBeLessThan(-1.5)
    // held while the ride is stopped (no speed): it still streams
    const still = buildSparks(PADS, { rand: dice() })
    fly(still, 0.2, 0, 1, 1)
    expect(still.alive()).toBeGreaterThan(15)
    still.dispose(); sp.dispose()
  })

  it('never passes a wild number on', () => {
    const sp = buildSparks(PADS, { rand: dice() })
    sp.burst(NaN, NaN); sp.burst(Infinity, Infinity)
    sp.step(NaN, NaN, NaN, NaN); sp.step(Infinity, -Infinity, Infinity, Infinity); sp.step(1 / 60, 2, 5, 1)
    for (const k of ['aHead', 'aTail', 'aGlow']) for (const v of sp.mesh.geometry.getAttribute(k).array as Float32Array) expect(Number.isFinite(v)).toBe(true)
    sp.dispose()
  })

  it('squashes the field flat and lights its pools for a landing', () => {
    const f = buildField(PADS, '#9e4dff')
    const uni = (name: string) => ((f.group.children.find((c) => c.name === name) as import('three').Mesh).material as import('three').ShaderMaterial).uniforms
    const at = { gap: 0.55, rest: 0.55, squeeze: 0, turn: 0, air: 1, clock: 1 }
    f.set(at)
    const top = uni('fieldSkirt').uTop.value, flare = uni('fieldSkirt').uFlare.value
    expect(uni('fieldPool').uFlash.value).toBe(0)
    f.set({ ...at, squash: 1, flash: 1 })
    expect(uni('fieldSkirt').uTop.value).toBeLessThan(top * 0.3)
    expect(uni('fieldSkirt').uFlare.value).toBeGreaterThan(flare + 0.5)
    expect(uni('fieldPool').uFlash.value).toBe(1)
    expect(f.group.children.find((c) => c.name === 'fieldPool')!.visible).toBe(true)
    f.set({ ...at, squash: NaN, flash: Infinity })
    expect(uni('fieldPool').uFlash.value).toBe(0)
    f.dispose()
  })
})

function mean(sp: ReturnType<typeof buildSparks>, axis: number): number {
  let sum = 0, n = 0
  for (let i = 0; i < SPARK_POOL; i++) if (sp.heat[i] > 0) { sum += sp.at[i * 3 + axis]; n++ }
  return n ? sum / n : 0
}
