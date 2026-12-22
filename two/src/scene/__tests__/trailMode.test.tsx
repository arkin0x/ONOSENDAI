/**
 * trailMode.test.tsx: what the chain trail costs in each of Settings' three
 * modes (store/trailSwitch.ts; owner, 2026-12-14: "You should verify that
 * when the chain trail is off, it's actually not being processed").
 *
 * Counted, on a synthetic chain of up to 50,000 actions, with PathTrail
 * mounted for real (elementRoot.ts):
 *
 * | What | How |
 * |---|---|
 * | Positions read | every index read of the store's positionHistory (a counting Proxy) |
 * | Actions read | every index read of the chain focusChain() hands over (a counting Proxy): the planes, the game moves, what is unpublished |
 * | Positions laid out | every placeCentre call, one per vertex position worked out |
 * | Frame callbacks | every useFrame registration (the head-riding vertex) |
 * | Lines drawn | the lineSegments mounted |
 *
 * Off: every count is zero, at mount and after a landing. The last 1,000: the
 * counts are the same for a chain of 5,000 and of 50,000, and bounded by
 * 1,000 movements. The whole trail: a position laid out for every action,
 * which shows the counts see the work.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const count = vi.hoisted(() => ({ placeCentre: 0, frames: 0, positions: 0, actions: 0 }))
vi.mock('../../lib/space', async (real) => {
  const actual = await real<typeof import('../../lib/space')>()
  return { ...actual, placeCentre: (...a: Parameters<typeof actual.placeCentre>) => { count.placeCentre++; return actual.placeCentre(...a) } }
})
vi.mock('@react-three/fiber', async (real) => ({ ...(await real<object>()), useFrame: () => { count.frames++ } }))

import { createElement } from 'react'
import { mount, settled, type Mounted } from '../../test/elementRoot'
import type { Position, ViewAxes } from '../../lib/space'
import type { ActionEvent } from '../../lib/events'
import { useCyberspace } from '../../store/useCyberspace'
import { RECENT_MOVES, chainTrail, chainTrailRecent, trailMode, type TrailMode } from '../../store/trailSwitch'
import { PathTrail } from '../PathTrail'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
const BASE = 1n << 84n

/** `items` behind a Proxy that counts each index read into count[key]. */
function counted<T>(items: T[], key: 'positions' | 'actions'): T[] {
  return new Proxy(items, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && prop.length > 0 && prop.charCodeAt(0) >= 48 && prop.charCodeAt(0) <= 57) count[key]++
      return Reflect.get(target, prop, receiver)
    },
  })
}

/** A walk of `n` actions along x, each a gibson on, all published. */
function chainOf(n: number): { positions: Position[]; actions: ActionEvent[] } {
  const positions: Position[] = []
  const actions: ActionEvent[] = []
  for (let i = 0; i < n; i++) {
    const p = { x: BASE + BigInt(i), y: BASE, z: BASE }
    positions.push(p)
    actions.push({ id: `a${i}`, plane: 0, position: p, role: i === 0 ? 'spawn' : 'hop' } as unknown as ActionEvent)
  }
  return { positions, actions }
}

/** Stand on a chain of `n` actions at its head; the chain and its positions read through counting Proxies. */
function standOn(c: { positions: Position[]; actions: ActionEvent[] }): void {
  const history = counted(c.positions, 'positions')
  const chain = counted(c.actions, 'actions')
  const head = c.positions[c.positions.length - 1]
  useCyberspace.setState({
    positionHistory: history, focusChain: () => chain, events: [], published: {},
    position: head, anchor: head, anchorPlane: 0, scaleExp: 0, spectate: null, focus: null, exploreIndex: null,
  })
}

function setMode(mode: TrailMode): void {
  chainTrail.set(mode === 'full')
  chainTrailRecent.set(mode === 'recent')
  expect(trailMode()).toBe(mode)
}

function zero(): void {
  count.placeCentre = 0
  count.frames = 0
  count.positions = 0
  count.actions = 0
}

const lines = (m: Mounted): number => m.all().filter((h) => h.type === 'lineSegments').length

/** Mount the trail on a chain of `n` and land one more move: the counts of each. */
async function measure(n: number): Promise<{ mount: typeof count; step: typeof count; lines: number; m: Mounted }> {
  const c = chainOf(n + 1)
  const first = { positions: c.positions.slice(0, n), actions: c.actions.slice(0, n) }
  standOn(first)
  zero()
  const m = await mount(createElement(PathTrail, { axes: AXES, scaleExp: 0 }))
  await settled()
  const atMount = { ...count }
  const drawn = lines(m)
  zero()
  standOn(c)
  await settled()
  return { mount: atMount, step: { ...count }, lines: drawn, m }
}

let open: Mounted | null = null
afterEach(async () => {
  await open?.unmount()
  open = null
  setMode('recent')
})

describe('the chain trail fully off (owner, 2026-12-14: "truly and completely off")', () => {
  it('reads nothing off the chain, lays out nothing, draws nothing and runs nothing in a frame, at mount or after a landing', async () => {
    setMode('off')
    const r = await measure(50_000)
    open = r.m
    expect(r.mount).toEqual({ placeCentre: 0, frames: 0, positions: 0, actions: 0 })
    expect(r.step).toEqual({ placeCentre: 0, frames: 0, positions: 0, actions: 0 })
    expect(r.lines).toBe(0)
    expect(r.m.all()).toHaveLength(0)
  })
})

describe('the last 1,000 movements (the default)', () => {
  it('costs the same on a chain of 5,000 as on one of 50,000, bounded by 1,000 movements', async () => {
    expect(RECENT_MOVES).toBe(1_000)
    setMode('recent')
    const short = await measure(5_000)
    await short.m.unmount()
    const long = await measure(50_000)
    open = long.m
    expect(long.mount).toEqual(short.mount)
    expect(long.step).toEqual(short.step)
    for (const r of [long.mount, long.step]) {
      // Each of the 1,001 positions of 1,000 movements laid out once, each read a bounded number of times.
      expect(r.placeCentre).toBeLessThanOrEqual(RECENT_MOVES + 1)
      expect(r.positions).toBeLessThanOrEqual(3 * (RECENT_MOVES + 1))
      expect(r.actions).toBeLessThanOrEqual(6 * (RECENT_MOVES + 1))
    }
    // The head-riding vertex: one frame callback, once per render.
    expect(long.mount.frames).toBeGreaterThan(0)
    expect(long.lines).toBeGreaterThan(0)
    // Exactly 1,000 movements drawn: the solid line's draw range is two vertices a segment.
    const walked = long.m.all().filter((h) => h.type === 'lineSegments').map((h) => (h.props.geometry as { drawRange: { count: number } }).drawRange.count)
    expect(Math.max(...walked)).toBe(2 * RECENT_MOVES)
    // Recorded for the PR (printed once).
    console.log('trail counts, last 1,000:', JSON.stringify({ chain5k: short, chain50k: long }, (k, v) => (k === 'm' ? undefined : v)))
  })

  it('a chain no longer than 1,000 movements is drawn whole, as the full trail draws it', async () => {
    setMode('recent')
    const r = await measure(600)
    open = r.m
    expect(r.mount.placeCentre).toBe(600)
    const walked = r.m.all().filter((h) => h.type === 'lineSegments').map((h) => (h.props.geometry as { drawRange: { count: number } }).drawRange.count)
    // 600 positions and the landing measure() adds: 600 movements.
    expect(Math.max(...walked)).toBe(2 * 600)
  })
})

describe('the whole trail, for the counts above to be read against', () => {
  it('lays out a position for every action of the chain', async () => {
    setMode('full')
    const r = await measure(50_000)
    open = r.m
    expect(r.mount.placeCentre).toBe(50_000)
    expect(r.mount.actions).toBeGreaterThanOrEqual(50_000)
    console.log('trail counts, whole chain of 50,000:', JSON.stringify({ mount: r.mount, step: r.step }))
  })
})
