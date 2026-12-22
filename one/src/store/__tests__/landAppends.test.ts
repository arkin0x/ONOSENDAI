/**
 * landAppends.test.ts - a landing grows the chain by appending, and says so
 * (lib/appendLineage.ts), so nothing that keeps an answer as the chain grows
 * reads the whole chain again at each step (owner, 2026-12-14: "any size
 * chain with no slowdown"). The events, the positions drawn and the parsed
 * chain after a landing are each known to begin with the ones before it, and
 * the parse is the one a whole build gives.
 */

import { provedHop } from '../fixtures/provedHop'
import { describe, it, expect, beforeAll } from 'vitest'
import { useCyberspace } from '../useCyberspace'
import { placeSpawn } from '../fixtures/placeSpawn'
import { knownPrefix } from '../../lib/appendLineage'
import { buildChain } from '../../lib/events'
import { grownFrom } from '../../lib/unsent'

async function land(dx: bigint): Promise<void> {
  const s = useCyberspace.getState()
  useCyberspace.setState({ pendingTarget: { ...s.position, x: s.position.x + dx } })
  await s.applyProofMessage({
    type: 'done', id: 0, mode: 'hop', elapsedMs: 1, ...provedHop(useCyberspace.getState()),
    terrainK: 8, lca: { x: 1, y: 0, z: 0 }, totalOps: 1,
  })
}

describe('a landing appends', () => {
  beforeAll(async () => {
    await placeSpawn()
    await land(1n)
  })

  it('grows the events, the positions and the parse by appending, known without a pass over them', async () => {
    const before = useCyberspace.getState()
    const actionsBefore = before.actions()
    await land(1n)
    await land(-1n)
    const after = useCyberspace.getState()
    expect(after.events.length).toBe(before.events.length + 2)
    expect(knownPrefix(before.events, after.events)).toBe(true)
    expect(knownPrefix(before.positionHistory, after.positionHistory)).toBe(true)
    expect(grownFrom(before.events, after.events)).toBe(true)
    const actionsAfter = after.actions()
    expect(knownPrefix(actionsBefore, actionsAfter)).toBe(true)
    // The same chain a whole build reads, action for action.
    const view = (a: unknown): string => JSON.stringify(a, (_k, v: unknown) => (typeof v === 'bigint' ? `${v}` : v))
    expect(view(actionsAfter)).toBe(view(buildChain(after.events)))
    expect(after.positionHistory.map((p) => `${p.x}`)).toEqual(actionsAfter.map((a) => `${a.position.x}`))
  })
})
