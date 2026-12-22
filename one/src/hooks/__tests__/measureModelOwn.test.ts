/**
 * measureModel with `own` (owner, 2026-12-15: "when you put a composite shard (one that has sub-shards) into the
 * hotbar, it only shows the boxes and nothing else"). The shard in hand is fitted by its bounds with its parts, so a
 * composite of yours is measured with its pieces from your workshop first (lib/parts.ts fetchOwnFirst), as it is drawn
 * in hand (terrain/HeldShard.tsx). Measured from the relays alone, a piece no relay holds is a one-unit placeholder.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

// No relay holds the piece, and nothing here may reach one.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), queryAny: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))

import { newShard, toPayload, type ShardModel } from 'sno-core/shards'
import { setLocalObjects } from '../../lib/parts'
import { measureModel } from '../useItemModel'

const ME = 'e'.repeat(64)
const pillar: ShardModel = { ...newShard('Pillar'), vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 6, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], mode: 'solid' }
const gate = (d: string): ShardModel => ({ ...newShard('Gate'), vertices: [], faces: [], refs: [['a', `33331:${ME}:${d}`]], parts: [{ ref: 0, at: [0, 0, 0], turn: [0, 0, 0], step: 0 }] })

afterEach(() => { setLocalObjects(null) })

describe('a composite of yours, measured for your hand', () => {
  it('own: its piece from your workshop, six units tall', async () => {
    setLocalObjects((a) => (a.pubkey === ME && a.d === 'own-pillar' ? toPayload(pillar) : undefined))
    const e = await measureModel(gate('own-pillar'), true)
    expect(e).not.toBeNull()
    expect(2 * e!.half[1]).toBeCloseTo(6, 6)
  })

  it('not own (a thing found in the world): the relays alone, so a piece no relay holds is not measured from your workshop', async () => {
    setLocalObjects((a) => (a.pubkey === ME && a.d === 'world-pillar' ? toPayload(pillar) : undefined))
    const e = await measureModel(gate('world-pillar'))
    expect(e === null || 2 * e.half[1] < 6).toBe(true)
  }, 20_000)
})
