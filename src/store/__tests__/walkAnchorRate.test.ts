/**
 * walkAnchorRate.test.ts - how many movement actions a walk publishes
 * (movement anchoring, arkinox, RULED 2026-12-18). One minute of fluid WALK,
 * never stopping, wandering a floor with pillars: a turn every 1.5 s, some
 * sharp, some gentle, under gravity, proofs at a phone's pace. Before
 * anchoring, every turn closed a segment (an action every 1.3 to 1.8 s,
 * movement-rate FINDINGS); now a walk publishes when it stops, every
 * ANCHOR_EVERY_MS (10 s) and where the line from the last action would cross
 * a wall. Every published hop stays a valid chain step, clear of every wall.
 *
 * The walk here uses only what WALK had before anchoring too, so the same file
 * measures either (the PR's before and after).
 */
import '../../test/steadySpawn'
import { provedFor } from '../fixtures/provedHop'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

const posted: Array<{ id: number; mode: string; from: { x: bigint; y: bigint; z: bigint }; to: { x: bigint; y: bigint; z: bigint } }> = []
vi.mock('../../lib/workers', () => ({
  postProof: vi.fn((req: (typeof posted)[number]) => { posted.push(req) }),
  cancelProof: vi.fn(),
  setProofHandler: vi.fn(),
}))
vi.mock('../../lib/calibration', async (orig) => {
  const mod = await orig<typeof import('../../lib/calibration')>()
  return { ...mod, recommendedHopHeight: () => 40 }
})
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})

import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { tickFall, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, wallItemsAt, wallsBuilt } from '../walkWalls'
import * as walls from '../walkWalls'
import { resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkFacing } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { withConstrain } from '../../lib/walkConstrain'
import { resetWalkClock } from '../../lib/stallDt'
import { buildChain, firstBreak } from '../../lib/events'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const worldItemsOriginal = useShards.getState().worldItems
type V3 = [number, number, number]

function boxes(name: string, list: Array<[V3, V3]>): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: Array<[number, number, number]> = []
  for (const [lo, hi] of list) {
    const base = vertices.length
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) vertices.push({ p: [x, y, z], c: [1, 1, 1] })
    for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([base + a, base + b, base + c], [base + a, base + c, base + d])
  }
  return withConstrain({ ...newShard(name), mode: 'solid', vertices, faces }, 'all')
}

function world(start: Position, ...placed: Array<[ShardModel, V3]>): WorldItem[] {
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const items: WorldItem[] = placed.map(([shard, o], n) => ({ key: `w${n}-${shard.id}`, type: 'shard', at: { x: start.x + BigInt(o[0]), y: start.y + BigInt(o[1]), z: start.z + BigInt(o[2]) }, plane, height: 84, mine: false, shard }))
  useShards.setState({ worldItems: () => items })
  return items
}

/** The floor, and pillars 2 by 2, 4 high, on a grid 12 apart: the walk weaves between them. */
function room(): Array<[V3, V3]> {
  const out: Array<[V3, V3]> = [[[-120, -1, -120], [120, 0, 120]]]
  for (let x = -96; x <= 96; x += 12) for (let z = -96; z <= 96; z += 12) if (x !== 0 || z !== 0) out.push([[x + 5, 0, z + 5], [x + 7, 4, z + 7]])
  return out
}

function done(req: (typeof posted)[number]) {
  return { type: 'done' as const, id: req.id, mode: req.mode as 'hop' | 'sidestep', elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 }
}

let clock = 1_000_000
function frame(ms = 16): void {
  clock += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
}
const key = (code: string) => ({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })
function face(deg: number): void {
  const r = (deg * Math.PI) / 180
  walkFacing.forward = { x: Math.sin(r), y: 0, z: -Math.cos(r) }
  walkFacing.right = { x: Math.cos(r), y: 0, z: Math.sin(r) }
  walkFacing.valid = true
}

let start: Position
beforeEach(async () => {
  posted.length = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  walkKeysReleased()
  useWalk.getState().exit()
  useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
  useShards.setState({ worldItems: worldItemsOriginal })
  useWorkshop.setState({ open: false })
  clearWalls()
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  start = { ...useCyberspace.getState().position }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  resetFluid()
  resetWalkClock()
  face(0)
})

afterEach(() => {
  resetWalkClock()
  walkKeysReleased()
  useWalk.getState().exit()
  useFluidWalk.setState({ on: false })
  walkFacing.valid = false
  resetFluid()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** A turn every 1.5 s: this list of headings, degrees right of -Z, in turn (sharp and gentle, never back on itself). */
const HEADINGS = [0, 30, 75, 40, 0, -45, -90, -60, -20, 20, 65, 110, 80, 45, 10, -30, -80, -120, -90, -50]

describe('the rate a walk publishes at', () => {
  it('one minute of fluid WALK, never stopping, weaving between pillars: how many actions, every hop a valid step clear of every wall', async () => {
    world(start, [boxes('Room', room()), [0, -1, 0]])
    useWalk.getState().setGravity(true)
    useWalk.getState().enter()
    useCyberspace.setState({ screenAxes: AXES })
    frame(16)
    await wallsBuilt()
    let crossings = 0
    const unsub = useCyberspace.subscribe((s, prev) => { if (s.cursor.x !== prev.cursor.x || s.cursor.y !== prev.cursor.y || s.cursor.z !== prev.cursor.z) crossings++ })
    walkKeyDown(key('KeyW'))
    let landed = 0
    let lastLand = clock
    const t0 = clock
    for (let t = 0; t < 60_000; t += 16) {
      face(HEADINGS[Math.floor(t / 1500) % HEADINGS.length])
      frame(16)
      await Promise.resolve(); await Promise.resolve()
      // A proof at a phone's pace: 300 ms each, in order.
      if (landed < posted.length && clock - lastLand >= 300) {
        await useCyberspace.getState().applyProofMessage(done(posted[landed]))
        landed++
        lastLand = clock
        await vi.waitFor(() => undefined)
      }
    }
    walkKeyUp('KeyW')
    // Stop, and let everything land.
    for (let n = 0; n < 400; n++) {
      frame(50)
      await Promise.resolve(); await Promise.resolve()
      const w = useWalk.getState()
      if (landed < posted.length) { await useCyberspace.getState().applyProofMessage(done(posted[landed])); landed++; await vi.waitFor(() => undefined) }
      else if (w.queue.length === 0 && w.open === null && w.running === null && w.handed === 0) break
    }
    unsub()
    const seconds = (clock - t0) / 1000
    const events = useCyberspace.getState().events.slice(1)
    process.stderr.write(`RATE walked ${crossings} gibsons in ${seconds.toFixed(0)} s, published ${events.length} actions (one per ${(seconds / Math.max(1, events.length)).toFixed(1)} s)\n`)
    // Everything landed, on one whole chain, ending where the walker stands.
    expect(events.length).toBe(posted.length)
    expect(firstBreak(buildChain(useCyberspace.getState().events, useCyberspace.getState().identity.pubkey))).toBeNull()
    expect(useCyberspace.getState().position).toEqual(useCyberspace.getState().cursor)
    expect(crossings).toBeGreaterThan(300)
    // Movement anchoring: about one action per 10 s, and a few at pillars, never one at every turn (40 turns here).
    const sight = (walls as { sightLine?: (a: Position, b: Position, items: ReturnType<typeof wallItemsAt>) => unknown }).sightLine
    if (sight) {
      expect(events.length).toBeLessThanOrEqual(15)
      const items = wallItemsAt(useCyberspace.getState().plane, start)
      for (const p of posted) expect(sight(p.from, p.to, items)).toBeNull()
    }
  }, 120_000)
})
