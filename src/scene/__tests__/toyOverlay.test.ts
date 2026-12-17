/**
 * toyOverlay.test.ts - the prize toys in front of blocks (owner, 2026-12-17: "item bubbles behind blocks - please fix.
 * they need to be in front"): every group under the toys sorts after the world, groups a model mounts later too, and
 * the depth is cleared once, first among them, and nothing else.
 */

import { describe, expect, it, vi } from 'vitest'
import { Group, Mesh, Sprite } from 'three'
import { DEPTH_CLEAR_ORDER, TOY_GROUP_ORDER, depthClearer, keepToyOrder } from '../toyOverlay'

describe('the toys sort after the world', () => {
  it('every group under the toys carries their order, and one mounted later is caught on the next frame', () => {
    const root = new Group()
    const toy = new Group(), spin = new Group(), fit = new Group()
    const halo = new Sprite()
    root.add(toy); toy.add(halo, spin); spin.add(fit)
    expect(keepToyOrder(root)).toBe(4)
    for (const g of [root, toy, spin, fit]) expect(g.renderOrder).toBe(TOY_GROUP_ORDER)
    // A sprite or a mesh keeps its own order within the toys: only groups reset three's group order.
    expect(halo.renderOrder).toBe(0)
    expect(keepToyOrder(root)).toBe(0)
    const part = new Group()
    fit.add(part)
    expect(keepToyOrder(root)).toBe(1)
    expect(part.renderOrder).toBe(TOY_GROUP_ORDER)
  })

  it('the clearer is drawn first among the toys, in the transparent pass, writes nothing and clears only the depth', () => {
    const c = depthClearer()
    expect(c).toBeInstanceOf(Mesh)
    expect(c.renderOrder).toBe(DEPTH_CLEAR_ORDER)
    expect(c.frustumCulled).toBe(false)
    const m = c.material as { transparent: boolean; colorWrite: boolean; depthWrite: boolean; depthTest: boolean }
    expect(m).toMatchObject({ transparent: true, colorWrite: false, depthWrite: false, depthTest: false })
    const order: string[] = []
    const gl = {
      clearDepth: vi.fn(() => order.push('clear depth')), clear: vi.fn(), clearStencil: vi.fn(), clearColor: vi.fn(),
      state: { buffers: { depth: { setMask: vi.fn((on: boolean) => order.push(`depth mask ${on}`)) } } },
    }
    c.onBeforeRender(gl as never, null as never, null as never, null as never, null as never, null as never)
    expect(gl.clearDepth).toHaveBeenCalledTimes(1)
    // A clear obeys the depth write mask, which the draw before often left off: it is turned on first.
    expect(order).toEqual(['depth mask true', 'clear depth'])
    expect(gl.clear).not.toHaveBeenCalled()
    expect(gl.clearStencil).not.toHaveBeenCalled()
    expect(gl.clearColor).not.toHaveBeenCalled()
  })
})
