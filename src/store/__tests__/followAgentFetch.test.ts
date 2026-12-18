/**
 * followAgentFetch.test.ts: how ACTIVATE asks the relays and publishes, through lib/relay.ts (mocked; nothing is
 * published). Each relay has FETCH_MS, a relay this visit counted as hung is dialled anyway (evenHung), and both the
 * read and the publish are a person's tap (`deliberate`), so a relay that wants a sign-in is signed in to even after
 * the signer refused or ran out of time there earlier (the owner, 2026-12-18). ONOSENDAI's relay, the general relays
 * and the configured ones are asked together, best effort; the general relays are written to only with no 10002.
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
import { normalizeURL } from 'nostr-tools/utils'
import { CYBERSPACE_RELAY, publishMany, queryEachAt, relaySet } from '../../lib/relay'
import { FALLBACK_RELAYS, FETCH_MS, activateAgent, setFollowDeps } from '../followAgent'

const me = localSigner(generateSecretKey())
const agent = localSigner(generateSecretKey())

afterEach(() => { setFollowDeps(null); vi.mocked(queryEachAt).mockClear(); vi.mocked(publishMany).mockClear() })

describe('ACTIVATE asking the relays', () => {
  it('asks ONOSENDAI\'s relay, the general relays and the configured ones together, 12 s or more each, a hung one dialled anyway, signing in where asked', async () => {
    setFollowDeps({ sign: (t) => me.signEvent(t), self: () => me.pubkey, now: () => 2_000_000_000 })
    expect(FETCH_MS).toBeGreaterThanOrEqual(12_000)
    expect(FETCH_MS).toBeLessThanOrEqual(15_000)
    expect((await activateAgent(agent.pubkey)).ok).toBe(true)
    const [relays, , wait, opts] = vi.mocked(queryEachAt).mock.calls[0]
    expect(relays[0]).toBe(CYBERSPACE_RELAY)
    for (const g of FALLBACK_RELAYS) expect(relays).toContain(g)
    for (const r of relaySet()) expect(relays.map((u) => normalizeURL(u))).toContain(normalizeURL(r))
    expect(wait).toBe(FETCH_MS)
    expect(opts).toEqual(expect.objectContaining({ evenHung: true, perRelay: true, deliberate: true }))
    // No 10002 anywhere, and every relay answered: nothing more asked.
    expect(vi.mocked(queryEachAt).mock.calls).toHaveLength(1)
  })

  it('publishes as a tap too, to ONOSENDAI\'s relay and the general relays when there is no 10002', async () => {
    setFollowDeps({ sign: (t) => me.signEvent(t), self: () => me.pubkey, now: () => 2_000_000_000 })
    expect((await activateAgent(agent.pubkey)).ok).toBe(true)
    const [to, , , opts] = vi.mocked(publishMany).mock.calls[0] as unknown as [string[], unknown, unknown, { deliberate?: boolean }]
    expect(to).toEqual([CYBERSPACE_RELAY, ...FALLBACK_RELAYS])
    expect(opts).toEqual({ deliberate: true })
  })

  it('a relay that missed while another answered is not waited on again', async () => {
    const late = FALLBACK_RELAYS[2]
    vi.mocked(queryEachAt).mockImplementation(async (relays) => relays.map((url) => (url === late ? { url, outcome: 'unreachable' as const, reason: 'relay hung, left alone for now', events: [] } : { url, outcome: 'answered' as const, events: [] })))
    setFollowDeps({ sign: (t) => me.signEvent(t), self: () => me.pubkey, now: () => 2_000_000_000 })
    expect((await activateAgent(agent.pubkey)).ok).toBe(true)
    expect(vi.mocked(queryEachAt).mock.calls).toHaveLength(1)
    vi.mocked(queryEachAt).mockReset()
    vi.mocked(queryEachAt).mockImplementation(async (relays: string[]) => relays.map((url) => ({ url, outcome: 'answered' as const, events: [] })))
  })
})
