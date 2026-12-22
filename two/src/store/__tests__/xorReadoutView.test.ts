/**
 * xorReadoutView.test.ts - XOR BITS in VIEW reads VIEW's cursor (owner item 66, 2026-12-11: "moving the cursor in VIEW
 * does not change the XOR BITS values").
 *
 * VIEW is a free view that brought the cursor along (`focus.drive`), so `atHead()` is false in it. The readout used to
 * fall through to the history branch there and show the last hop on the chain, whatever the cursor did. In VIEW it now
 * compares where you stand with VIEW's cursor, as the coordinate readout does (hud/Hud.tsx); in history and while
 * spectating it still reads the chain.
 */

import { provedHop } from '../fixtures/provedHop'
import { describe, it, expect, beforeAll } from 'vitest'
import { SPAWN, useCyberspace } from '../useCyberspace'
import { placeSpawn } from '../fixtures/placeSpawn'

async function land(dx: bigint): Promise<void> {
  const s = useCyberspace.getState()
  useCyberspace.setState({ pendingTarget: { ...s.position, x: s.position.x + dx } })
  await s.applyProofMessage({
    type: 'done', id: 0, mode: 'hop', elapsedMs: 1, ...provedHop(useCyberspace.getState()),
    terrainK: 8, lca: { x: 1, y: 0, z: 0 }, totalOps: 1,
  })
}

describe('XOR BITS in VIEW', () => {
  beforeAll(async () => {
    // Two hops, so the history branch (spawn+1 to spawn+2) differs from anything the cursor does.
    await placeSpawn()
    await land(1n); await land(1n)
  })

  it('at the head: you and the cursor', () => {
    useCyberspace.setState({ cursor: { ...SPAWN, x: SPAWN.x + 9n } })
    const [from, to] = useCyberspace.getState().readoutPair()
    expect(from).toEqual({ ...SPAWN, x: SPAWN.x + 2n })
    expect(to).toEqual({ ...SPAWN, x: SPAWN.x + 9n })
  })

  it('in VIEW: you and VIEW\'s cursor, following it as it moves', () => {
    useCyberspace.getState().viewHere()
    const s = useCyberspace.getState()
    expect(s.focus?.drive).toBe(true)
    expect(s.atHead()).toBe(false)
    const here = s.position
    const first = s.readoutPair()
    expect(first[0]).toEqual(here)
    expect(first[1]).toEqual(s.cursor)
    // Two different cells give two different pairs (and so two different readouts).
    s.aimView({ ...here, x: here.x + 5n, y: here.y + 3n }, s.anchorPlane)
    const moved = useCyberspace.getState().readoutPair()
    expect(moved[0]).toEqual(here)
    expect(moved[1]).toEqual({ ...here, x: here.x + 5n, y: here.y + 3n })
    s.aimView({ ...here, x: here.x + 17n }, s.anchorPlane)
    expect(useCyberspace.getState().readoutPair()[1]).toEqual({ ...here, x: here.x + 17n })
  })

  it('back at the head and into history: the chain as before', () => {
    useCyberspace.getState().clearFocus()
    useCyberspace.getState().explore(1)
    const [from, to] = useCyberspace.getState().readoutPair()
    expect(from).toEqual(SPAWN)
    expect(to).toEqual({ ...SPAWN, x: SPAWN.x + 1n })
    useCyberspace.getState().exploreStep(50)
  })
})
