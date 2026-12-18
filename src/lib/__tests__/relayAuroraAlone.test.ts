/**
 * relayAuroraAlone.test.ts - an Aurora entry (kind 3344) is never sent on its own (DECK-0010 §8.8.4): it travels only
 * inside a bag. Every send in lib/relay.ts refuses one, before any socket is touched.
 */

import { describe, expect, it, vi } from 'vitest'

const { AURORA_ALONE_REASON, publish, publishLight, publishMany, publishOnceTo } = await vi.importActual<typeof import('../relay')>('../relay')

const aurora = { id: 'a'.repeat(64), pubkey: 'b'.repeat(64), created_at: 1, kind: 3344, tags: [['-']], content: '', sig: 'c'.repeat(128) }

describe('an Aurora never goes alone', () => {
  it('publishMany, publish, publishOnceTo and publishLight refuse it', async () => {
    expect(await publishMany(['wss://relay.test'], aurora)).toEqual({ ok: false, reason: AURORA_ALONE_REASON })
    expect((await publish(aurora)).ok).toBe(false)
    expect((await publishOnceTo('wss://relay.test', aurora)).ok).toBe(false)
    expect(await publishLight(aurora)).toBe(false)
  })
})
