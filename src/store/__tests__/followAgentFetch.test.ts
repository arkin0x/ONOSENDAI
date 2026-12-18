/**
 * followAgentFetch.test.ts: how ACTIVATE asks the relays (a real player, 2026-12-18: one ACTIVATE after another
 * refused on a phone). Each relay has FETCH_MS, and a relay this visit counted as hung is dialled anyway (evenHung):
 * left out, it is "unreachable" without a dial and every retry fails at once for five minutes. The relays are mocked;
 * nothing is published.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  queryEachAt: vi.fn(async (relays: string[]) => relays.map((url) => ({ url, outcome: 'answered', events: [] }))),
  publishMany: vi.fn(async () => ({ ok: true, accepted: [] })),
}))

import '../useCyberspace'
import { generateSecretKey } from 'nostr-tools/pure'
import { localSigner } from '../../lib/signers'
import { queryEachAt } from '../../lib/relay'
import { GENERAL_RELAYS } from '../../lib/contacts'
import { FETCH_MS, activateAgent, setFollowDeps } from '../followAgent'

const me = localSigner(generateSecretKey())
const agent = localSigner(generateSecretKey())

afterEach(() => { setFollowDeps(null); vi.mocked(queryEachAt).mockClear() })

describe('ACTIVATE asking the relays', () => {
  it('waits 12 s or more on each relay and dials a hung one anyway', async () => {
    setFollowDeps({ sign: (t) => me.signEvent(t), self: () => me.pubkey, now: () => 2_000_000_000 })
    expect(FETCH_MS).toBeGreaterThanOrEqual(12_000)
    expect(FETCH_MS).toBeLessThanOrEqual(15_000)
    expect((await activateAgent(agent.pubkey)).ok).toBe(true)
    const [relays, , wait, opts] = vi.mocked(queryEachAt).mock.calls[0]
    for (const g of GENERAL_RELAYS) expect(relays).toContain(g)
    expect(wait).toBe(FETCH_MS)
    expect(opts).toEqual(expect.objectContaining({ evenHung: true, perRelay: true }))
  })

  it('asks again, hung or not, only the relays that missed', async () => {
    const late = GENERAL_RELAYS[2]
    vi.mocked(queryEachAt).mockImplementationOnce(async (relays) => relays.map((url) => (url === late ? { url, outcome: 'unreachable' as const, reason: 'relay hung, left alone for now', events: [] } : { url, outcome: 'answered' as const, events: [] })))
    setFollowDeps({ sign: (t) => me.signEvent(t), self: () => me.pubkey, now: () => 2_000_000_000 })
    expect((await activateAgent(agent.pubkey)).ok).toBe(true)
    const again = vi.mocked(queryEachAt).mock.calls[1]
    expect(again[0]).toEqual([late])
    expect(again[3]).toEqual(expect.objectContaining({ evenHung: true }))
  })
})
