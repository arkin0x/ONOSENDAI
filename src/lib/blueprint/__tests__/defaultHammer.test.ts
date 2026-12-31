/**
 * defaultHammer.test.ts - the default hammer's model, a design study (defaultHammerModel.ts): it reads as a built-in
 * object the way the Compiler does, it is the smaller and lighter of the two, its hold numbers lie on the model, and
 * nothing in the app reaches it yet.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fromPayload } from 'sno-core/shards'
import { DEFAULT_HAMMER_HOLD, defaultHammerModel } from '../defaultHammerModel'
import hammerJson from '../defaultHammer.sno.json'
import compilerJson from '../compilerBreaker.sno.json'

type Payload = { vertices: number[][]; ticks: number[][]; faces: number[][]; objects?: Record<string, { mode: string; vertices: unknown[] }> }
const box = (p: Payload): { lo: number[]; hi: number[] } => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  p.vertices.forEach((v, i) => v.forEach((x, k) => { const at = x + (p.ticks[i]?.[k] ?? 0) / 120; lo[k] = Math.min(lo[k]!, at); hi[k] = Math.max(hi[k]!, at) }))
  return { lo, hi }
}
const hammer = hammerJson as unknown as Payload, compiler = compilerJson as unknown as Payload

describe('the default hammer (a design study)', () => {
  it('reads as a solid with its one glowing part carried inside it', async () => {
    const m = await defaultHammerModel()
    expect(m).not.toBeNull()
    expect(m!.mode).toBe('solid')
    expect(fromPayload(JSON.parse(JSON.stringify(hammerJson)), 'default-hammer')).not.toBeNull()
    const parts = Object.values(hammer.objects ?? {})
    expect(parts).toHaveLength(1)
    // Far inside the 500 points of light the app draws for one object.
    expect(parts[0]!.vertices.length).toBeLessThanOrEqual(16)
  })

  it('is smaller than the Compiler every way, and no heavier to draw', () => {
    const h = box(hammer), c = box(compiler)
    for (const k of [0, 1, 2]) expect(h.hi[k]! - h.lo[k]!).toBeLessThan(c.hi[k]! - c.lo[k]!)
    // Still a two-hander: about three quarters of the Compiler's length.
    expect((h.hi[1]! - h.lo[1]!) / (c.hi[1]! - c.lo[1]!)).toBeGreaterThan(0.7)
    expect(hammer.faces.length).toBeLessThanOrEqual(compiler.faces.length)
  })

  it('has its hold numbers on the model: the grip under the head, the face and the hook at the head\'s two ends', () => {
    const h = box(hammer)
    expect(DEFAULT_HAMMER_HOLD.gripY).toBeGreaterThan(h.lo[1]!)
    expect(DEFAULT_HAMMER_HOLD.gripY).toBeLessThan(DEFAULT_HAMMER_HOLD.headY)
    expect(DEFAULT_HAMMER_HOLD.headY).toBeLessThan(h.hi[1]!)
    // The face at -X, the hook at +X (turned half round the haft, owner 2026-12-26), the haft on the Y axis.
    expect(DEFAULT_HAMMER_HOLD.faceX).toBeCloseTo(h.lo[0]!, 1)
    expect(DEFAULT_HAMMER_HOLD.hookX).toBeCloseTo(h.hi[0]!, 1)
  })

  it('is drawn only by the held tool and the pickup: nothing else under src names its model', () => {
    const named: string[] = []
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const at = join(dir, name)
        if (statSync(at).isDirectory()) walk(at)
        else if (/\.(ts|tsx)$/.test(name) && /defaultHammer/.test(readFileSync(at, 'utf8'))) named.push(at.replace(/\\/g, '/'))
      }
    }
    walk('src')
    expect(named.sort()).toEqual(['src/lib/blueprint/__tests__/defaultHammer.test.ts', 'src/lib/blueprint/defaultHammerModel.ts', 'src/scene/HammerPickup.tsx', 'src/terrain/HeldCompiler.tsx', 'src/terrain/__tests__/hammerFaceLeads.test.ts'])
  })
})
