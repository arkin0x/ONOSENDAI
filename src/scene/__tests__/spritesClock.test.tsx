/**
 * spritesClock.test.tsx - a sprite's place comes from the world clock (lib/worldClock.ts), so the clock is measured
 * while sprites are drawn, as for any moving object: a phone 30 seconds out would draw a fast one hundreds of gibsons
 * from where everyone else sees it (review of #1380, 2026-12-22).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
vi.mock('../../lib/relay', () => ({ publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('@react-three/fiber', async (real) => ({ ...(await real<object>()), useFrame: () => {}, useThree: (pick: (s: object) => unknown) => pick({ get: () => ({}) }) }))
vi.mock('../composerBudget', async (real) => ({ ...(await real<object>()), useComposerBufferType: () => 1016 }))
const moving = vi.hoisted(() => ({ n: 0, most: 0 }))
vi.mock('../../lib/worldClock', async (real) => ({ ...(await real<object>()), noteMoving: (d: number) => { moving.n += d; moving.most = Math.max(moving.most, moving.n) } }))

import { createElement } from 'react'
import type { ViewAxes } from '../../lib/space'
import { mount } from '../../test/elementRoot'
import { Sprites } from '../Sprites'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
afterEach(() => { moving.n = 0; moving.most = 0 })

describe('the world clock', () => {
  it('is measured while sprites are mounted, and no longer for them once they go', async () => {
    const m = await mount(createElement(Sprites, { axes: AXES }))
    expect(moving.n).toBe(1)
    await m.unmount()
    expect(moving.n).toBe(0)
    expect(moving.most).toBe(1)
  })
})
