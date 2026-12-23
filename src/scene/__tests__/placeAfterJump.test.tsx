/**
 * placeAfterJump.test.tsx - placing blocks in open air goes on working after a
 * long jump (lib/terrain/airPlace.ts bodyCells). With a block in hand, each way
 * of standing somewhere else far off is taken through the store, and a frame is
 * drawn before the scene or the field has followed (lib/renderFrame.ts), then one after.
 * Every read of the eye by bodyCells is counted, and one too many throws.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

const count = vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  const g = globalThis as unknown as Record<string, unknown>
  g.window ??= globalThis
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
  g.matchMedia ??= (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} })
  return { calls: 0, most: 0 }
})
/** Reads of the eye one call may make: a body a few blocks tall takes far fewer. */
const MOST_READS = 2000
vi.mock('../../lib/chains', async (orig) => ({
  ...(await orig<typeof import('../../lib/chains')>()),
  fetchChainEvents: async () => [],
  confirmChainEvents: async () => [],
}))
vi.mock('../../store/modeOrder', async (orig) => ({ ...(await orig<typeof import('../../store/modeOrder')>()), customModesApply: () => true }))
vi.mock('../../lib/terrain/airPlace', async (orig) => {
  const real = await orig<typeof import('../../lib/terrain/airPlace')>()
  return {
    ...real,
    bodyCells: (walker: readonly [number, number, number], eye: readonly [number, number, number] | null) => {
      let reads = 0
      count.calls++
      const counted = eye && new Proxy([...eye], { get: (t, k, r) => {
        count.most = Math.max(count.most, ++reads)
        if (reads > MOST_READS) throw new Error('bodyCells went on past the body')
        return Reflect.get(t, k, r)
      } }) as unknown as [number, number, number]
      return real.bodyCells(walker, counted)
    },
  }
})

import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { Marks } from '../TerrainLayer'
import { commitAnchor } from '../../lib/renderFrame'
import { enterHyperspaceTemplate, hyperjumpTemplate, type NostrEvent } from '../../lib/events'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { terrainCursor } from '../../lib/terrain/terrainCursor'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { airRefusal, headNow, offsetOf, setTerrainSession, syncTerrain, terrainSession, useTerrain } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { openViewAt, pressView } from '../../store/viewToggle'
import { currentPadMode, enterTerrainMode } from '../../store/padMode'
import type { Position, ViewAxes } from '../../lib/space'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const S = () => useCyberspace.getState()
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 30))
const far = (a: Position, b: Position): boolean => [a.x - b.x, a.y - b.y, a.z - b.z].some((d) => d > 1n << 16n || d < -(1n << 16n))

/** A stop far from `c`, in the same plane. */
function stopFrom(c: string): string {
  const head = c.startsWith('5') ? '1' : '5'
  return `${head}6db6db6db6db6db6db6db3e27c436f9d3b79fb5fc6457798936b3e749e38f5${parseInt(c.slice(-1), 16) & 1 ? '7' : '6'}`
}
let height = 100
async function boarding(): Promise<NostrEvent> {
  const s = S()
  return s.signEvent(enterHyperspaceTemplate({ createdAt: s.events[s.events.length - 1].created_at + 1, genesisId: s.genesisId, previousId: s.prevEventId, coordHex: s.coordHex(), proofHash: 'a'.repeat(64) }))
}
/** Your chain as another device of yours left it: boarded, and ridden far off. */
async function movedElsewhere(): Promise<NostrEvent[]> {
  const enter = await boarding()
  const c = S().coordHex()
  const from = height
  height += 7
  const jump = await S().signEvent(hyperjumpTemplate({ createdAt: enter.created_at + 1, genesisId: S().genesisId, previousId: enter.id, prevCoordHex: c, toCoordHex: stopFrom(c), fromHeight: from, toHeight: height, asOf: height, rootHex: '0'.repeat(64), mp: 'ab', mnHex: '0'.repeat(16) }))
  return [enter, jump]
}

let root: R3fRoot
/** The scene follows the store, as its commit does, and draws. */
async function followed(): Promise<void> {
  commitAnchor(S().anchor)
  await root.frame()
}
/** In MAIN with a block in hand and nothing under the cross, the ghost standing. */
async function inMain(): Promise<void> {
  if (currentPadMode() !== 'terrain') enterTerrainMode({ noFall: true })
  await settle()
  await syncTerrain()
  useTerrain.setState({ inventory: { ...emptyInventory(), hotbar: [5, 0, 0, 0, 0, 0, 0, 0, 0], counts: { 5: 9 }, slot: 0 } })
  await followed()
  expect(currentPadMode()).toBe('terrain')
  expect(terrainCursor.air).not.toBeNull()
}
let loaded = (): void => {}
/** The field is busy loading as you jump, as it is after any step: it stands where it was until `loaded`. */
function busy(): void {
  terrainSession!.ready = new Promise<void>((r) => { loaded = r })
  void syncTerrain()
}
/** A frame before the scene follows, then the scene there: the ghost stands by you and is asked about as ever. */
async function worksOn(was: Position): Promise<void> {
  count.calls = 0
  if (currentPadMode() !== 'terrain') enterTerrainMode({ noFall: true })
  expect(currentPadMode()).toBe('terrain')
  await root.frame()
  expect(count.calls).toBeGreaterThan(0)
  loaded()
  await settle()
  await inMain()
  expect(far(headNow(), was)).toBe(true)
  const s = terrainSession!
  const air = terrainCursor.air!
  offsetOf(s, headNow()).forEach((w, a) => expect(Math.abs(air.cell[a] - w)).toBeLessThan(32))
  expect(airRefusal(s, air as never)).toBe('Survey this chunk first.')
  expect(count.most).toBeLessThan(MOST_READS)
}

beforeEach(async () => {
  await placeSpawn()
  root = await r3fRoot()
  await root.render(createElement(Marks, { axes: AXES }))
  // The eye over the feet, looking level.
  root.state().camera.position.set(0, 1.6, 0)
  root.state().camera.updateMatrixWorld()
  await inMain()
  count.most = 0
})
afterEach(async () => {
  loaded()
  await root.unmount()
  await useTerrain.getState().exit()
  if (S().focus) S().clearFocus()
  setTerrainSession(null)
})

describe('placing goes on working', () => {
  it.each([20, 80])('back in MAIN from a VIEW 2^%d gibsons off', async (e) => {
    const home = headNow()
    const there = { ...home, x: home.x ^ (1n << BigInt(e)) }
    openViewAt(there, S().plane, 'THERE')
    await settle()
    await followed()
    expect(currentPadMode()).toBe('view')
    pressView()
    await worksOn(there)
  })

  it('where a hyperjump lands', async () => {
    S().adoptChain([await boarding()])
    await settle()
    const was = S().position
    await inMain()
    const from = height
    height += 7
    busy()
    expect(await S().completeRide({ previousId: S().prevEventId, toCoordHex: stopFrom(S().coordHex()), fromHeight: from, toHeight: height, asOf: height, rootHex: '1'.repeat(64), mp: 'ab', mnHex: '0'.repeat(16) })).toBe(true)
    await worksOn(was)
  })

  it('where another device of yours moved you', async () => {
    const was = S().position
    const events = await movedElsewhere()
    busy()
    S().adoptChain(events)
    await worksOn(was)
  })

  it('at your spawn, after a respawn from far off', async () => {
    S().adoptChain(await movedElsewhere())
    await settle()
    await inMain()
    const was = S().position
    count.most = 0
    busy()
    await S().respawn()
    await worksOn(was)
  })
})
