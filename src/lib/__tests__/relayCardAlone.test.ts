/**
 * relayCardAlone.test.ts - a blueprint card (kind 3343) is never sent on its
 * own (DECK-0010 §7.1 and §10): it travels only inside a bag (33330) or a
 * sealed entry (33335). Every send in lib/relay.ts refuses one, before any
 * socket is touched. Nor is a blueprint's record on the never-sent list (lib/blueprint/neverSent.ts).
 */

import { describe, expect, it, vi } from 'vitest'

// The real sends (every test file gets the offline relay otherwise): the refusal comes before any socket.
const { CARD_ALONE_REASON, RECORD_KEPT_REASON, publish, publishFirst, publishLight, publishMany, publishOnceTo } = await vi.importActual<typeof import('../relay')>('../relay')

const card = { id: 'a'.repeat(64), pubkey: 'b'.repeat(64), created_at: 1, kind: 3343, tags: [], content: '{}', sig: 'c'.repeat(128) }

describe('a card never goes alone', () => {
  it('publishMany, publish, publishOnceTo and publishLight refuse it', async () => {
    expect(await publishMany(['wss://relay.test'], card)).toEqual({ ok: false, reason: CARD_ALONE_REASON })
    expect((await publish(card)).ok).toBe(false)
    expect((await publishOnceTo('wss://relay.test', card)).ok).toBe(false)
    expect(await publishLight(card)).toBe(false)
  })
})

describe('a record on the never-sent list', () => {
  const record = (lookup: string) => ({ ...card, kind: 33343, tags: [['d', lookup]] })
  const listed = record('06b068d717d87fb5185396abe77ea387c12c74641f1af7eb3aad045cd9f23293')
  it('is refused by every send, before any socket', async () => {
    expect(await publishMany(['wss://relay.test'], listed)).toEqual({ ok: false, reason: RECORD_KEPT_REASON })
    expect((await publish(listed)).ok).toBe(false)
    expect((await publishFirst(listed)).ok).toBe(false)
    expect((await publishOnceTo('wss://relay.test', listed)).ok).toBe(false)
    expect(await publishLight(listed)).toBe(false)
  })
  it('so is a hidden recipe\'s, one signed long before it was listed too', async () => {
    const { setHiddenRecipesForTest } = await import('../blueprint/hiddenRecipes')
    setHiddenRecipesForTest([{ title: 'A stand-in', prizes: { ['e'.repeat(64)]: { type: 'tool', tool: 'compiler' } } }])
    try {
      expect(await publishMany(['wss://relay.test'], record('e'.repeat(64)))).toEqual({ ok: false, reason: RECORD_KEPT_REASON })
      expect(await publishLight(record('e'.repeat(64)))).toBe(false)
    } finally { setHiddenRecipesForTest([]) }
  })
  it('any other blueprint\'s goes on to the relay', async () => {
    // It gets as far as a socket, which is this one and opens nothing.
    const asked: string[] = []
    vi.stubGlobal('WebSocket', class { constructor(url: string) { asked.push(url); throw new Error('no socket') } })
    for (const other of [record('d'.repeat(64)), { ...record('d'.repeat(64)), tags: [] }]) expect(await publishMany(['wss://relay.test'], other)).not.toMatchObject({ reason: RECORD_KEPT_REASON })
    expect(asked.length).toBeGreaterThan(0)
    vi.unstubAllGlobals()
  })
})
