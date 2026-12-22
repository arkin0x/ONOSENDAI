/**
 * slimEvent.test.ts - a checked chain action kept without its openings
 * (lib/slimEvent.ts): it names itself, the chain rules read it as they read
 * it whole, a damaged one is caught, nothing from a relay passes as one, and a
 * long chain's memory is bounded per action.
 */

import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, verifiedSymbol } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { buildChain, hopProofForm, hopTemplate, parseAction, positionHex, spawnTemplate, type NostrEvent } from '../events'
import { compactAnswers, eventBytes, isSlim, settledLead, settleIfShort, slimmedChain, slimOf, slimSettled, SLIM_MIN_CHARS } from '../slimEvent'
import { auditCanonical, canonicalHolds, flushCanonicalNotes, noteCanonicalHolds, pendingNotes, resetCanonicalHeld, setCanonicalWritable } from '../canonicalHeld'
import { verifyOnce } from '../verifiedSigs'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const home = coordToXyz(hexToCoord(pk))
const at = (k: number): { x: bigint; y: bigint; z: bigint } => ({ x: home.x + BigInt(k), y: home.y, z: home.z })
const hex = (n: number, seed: number): string => { let s = ''; let x = seed; while (s.length < n) { x = (x * 1103515245 + 12345) >>> 0; s += x.toString(16).padStart(8, '0') } return s.slice(0, n) }

/** A signed chain: a spawn and `n - 1` v2 hops with openings of the real size (8,192 hex). */
function chainOf(n: number): NostrEvent[] {
  const out: NostrEvent[] = [finalizeEvent(spawnTemplate(pk, 1_000), sk) as NostrEvent]
  for (let k = 1; k < n; k++) {
    out.push(finalizeEvent(hopTemplate({
      createdAt: 1_000 + k, genesisId: out[0].id, previousId: out[k - 1].id,
      prevCoordHex: k === 1 ? pk : positionHex(at(k - 1), home.plane), to: at(k), plane: home.plane, proofHash: hex(64, k), mn: hex(16, k), mp: hex(8_192, k),
    }), sk) as NostrEvent)
  }
  return out
}

const ruleView = (v: unknown): string => JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? `${x}n` : k === 'mp' ? undefined : x))
const copy = (e: NostrEvent): NostrEvent => JSON.parse(JSON.stringify(e)) as NostrEvent

describe('slimOf and isSlim', () => {
  const chain = chainOf(6)

  it('drops a v2 hop to about a tenth, with a 64-hex placeholder that names itself', () => {
    const hop = chain[3]
    const slim = slimOf(hop)
    expect(slim).not.toBe(hop)
    const mp = slim.tags.find((t) => t[0] === 'mp')![1]
    expect(mp).toMatch(/^[0-9a-f]{64}$/)
    expect(eventBytes(slim)).toBeLessThan(eventBytes(hop) / 8)
    expect(isSlim(copy(slim))).toBe(true)
    expect(isSlim(hop)).toBe(false)
    // Everything but the openings as it was.
    expect(copy({ ...slim, tags: slim.tags.filter((t) => t[0] !== 'mp') })).toEqual(copy({ ...hop, tags: hop.tags.filter((t) => t[0] !== 'mp') }))
    // Slimming a slim action is that action.
    expect(slimOf(slim)).toBe(slim)
    expect(copy(slimOf(copy(slim)))).toEqual(copy(slim))
  })

  it('a slim action changed in any field is not slim: it is then checked whole, and fails', () => {
    const slim = copy(slimOf(chain[2]))
    const changed: NostrEvent[] = [
      { ...slim, created_at: slim.created_at + 1 },
      { ...slim, sig: `${slim.sig.slice(0, -1)}${slim.sig.endsWith('0') ? '1' : '0'}` },
      { ...slim, content: 'x' },
      { ...slim, tags: slim.tags.map((t) => (t[0] === 'C' ? ['C', positionHex(at(99), home.plane)] : t)) },
      { ...slim, tags: slim.tags.map((t) => (t[0] === 'mp' ? ['mp', `${t[1].slice(0, -1)}${t[1].endsWith('0') ? '1' : '0'}`] : t)) },
    ]
    for (const e of changed) expect(isSlim(e)).toBe(false)
  })

  it('the chain rules read a slim chain exactly as the whole one', () => {
    const slim = chain.map(slimOf)
    expect(ruleView(buildChain(slim, pk))).toBe(ruleView(buildChain(chain, pk)))
    for (let i = 0; i < chain.length; i++) {
      expect(ruleView(parseAction(slim[i]))).toBe(ruleView(parseAction(chain[i])))
      expect(hopProofForm(slim[i])).toBe(hopProofForm(chain[i]))
    }
  })

  it('keeps whole what the placeholder would change: a hop whose mp is not hex, a doubled mp, a short one, anything not an action', () => {
    const bad = finalizeEvent({ ...chain[1], tags: chain[1].tags.map((t) => (t[0] === 'mp' ? ['mp', `${'Z'}${t[1].slice(1)}`] : t)) }, sk) as NostrEvent
    expect(slimOf(bad)).toBe(bad)
    // The hop it was is broken by its mp, and stays broken.
    expect(parseAction(bad)).toBeNull()
    const doubled = finalizeEvent({ ...chain[1], tags: [...chain[1].tags, ['mp', hex(8_192, 7)]] }, sk) as NostrEvent
    expect(slimOf(doubled)).toBe(doubled)
    const short = finalizeEvent({ ...chain[1], tags: chain[1].tags.map((t) => (t[0] === 'mp' ? ['mp', hex(SLIM_MIN_CHARS - 2, 3)] : t)) }, sk) as NostrEvent
    expect(slimOf(short)).toBe(short)
    const note = finalizeEvent({ kind: 1, created_at: 1, tags: [['mp', hex(8_192, 1)]], content: '' }, sk) as NostrEvent
    expect(slimOf(note)).toBe(note)
    expect(slimOf(chain[0])).toBe(chain[0])
  })

  it('a sidestep keeps its three openings as one placeholder, which the rules only read as there', () => {
    const side = finalizeEvent({ kind: 3333, created_at: 5, content: '', tags: [['A', 'sidestep'], ['mp', `${hex(4_000, 1)}::${hex(4_000, 2)}`]] }, sk) as NostrEvent
    const slim = slimOf(side)
    expect(slim).not.toBe(side)
    expect(isSlim(copy(slim))).toBe(true)
    expect(hopProofForm(slim)).toBe(hopProofForm(side))
  })

  it('a slim-shaped event from anywhere else is still refused: its signature cannot be checked, and is never taken on trust', () => {
    // Anyone can compute a placeholder. Only this device's own store vouches for one.
    const forged = copy(slimOf(chain[4]))
    expect(isSlim(forged)).toBe(true)
    expect(verifyOnce(forged)).toBe(false)
  })

  it('a slim copy of an action this page checked is marked checked in this page only', () => {
    const hop = copy(chain[5])
    expect(verifyOnce(hop)).toBe(true)
    const slim = slimOf(hop)
    expect(verifyOnce(slim)).toBe(true)
    // What goes to storage or a worker carries no mark.
    expect(verifyOnce(copy(slim))).toBe(false)
  })
})

describe('slimmedChain', () => {
  const chain = chainOf(80)

  it('slims what a relay has and this page checked, never the newest fullTail, and nothing else', () => {
    const unsent = new Set([chain[3].id])
    const unchecked = new Set([chain[4].id])
    const { events, ids } = slimmedChain(chain, (id) => !unsent.has(id), (e) => !unchecked.has(e.id), 64)
    expect(events).not.toBe(chain)
    expect(events[3]).toBe(chain[3])
    expect(events[4]).toBe(chain[4])
    for (let i = chain.length - 64; i < chain.length; i++) expect(events[i]).toBe(chain[i])
    expect(ids).toEqual(chain.slice(1, chain.length - 64).filter((_, i) => i + 1 !== 3 && i + 1 !== 4).map((e) => e.id))
    for (const id of ids) expect(isSlim(events.find((e) => e.id === id)!)).toBe(true)
    // Nothing due: the same array.
    expect(slimmedChain(events, (id) => !unsent.has(id), (e) => !unchecked.has(e.id), 64).events).toBe(events)
  })
})

describe('settleIfShort (the diet settles a loaded chain a slice at a time)', () => {
  it('settles what slimOf would hand back as it is, and nothing slimOf would slim', () => {
    const chain = chainOf(6)
    // As a load reads them back: new objects, none settled yet.
    const loaded = [copy(chain[0]), copy(slimOf(chain[1])), copy(slimOf(chain[2])), copy(chain[3]), copy(chain[4]), copy(chain[5])]
    expect(loaded.map(slimSettled)).toEqual([false, false, false, false, false, false])
    expect(loaded.map(settleIfShort)).toEqual([true, true, true, false, false, false])
    expect(loaded.map(slimSettled)).toEqual([true, true, true, false, false, false])
    for (const e of loaded.slice(0, 3)) expect(slimOf(e)).toBe(e)
    for (const e of loaded.slice(3)) expect(isSlim(slimOf(e))).toBe(true)
    // The settled run at the front, for the next pass to start after.
    expect(settledLead(loaded)).toBe(3)
  })
})

describe('soundId (review of #1033, F2)', () => {
  it('nothing is compacted on a remembered signature alone: a copy whose bytes do not hash to its id stays whole', () => {
    const chain = chainOf(70)
    // A stored copy (no page's mark on it) with other openings under the same id and signature.
    const forged = chain.map((e, i) => (i === 3 ? { ...copy(e), tags: e.tags.map((t) => (t[0] === 'mp' ? ['mp', hex(8_192, 999)] : t)) } : e))
    const { events } = slimmedChain(forged, () => true, () => true, 64)
    expect(events[3]).toBe(forged[3])
    expect(isSlim(events[4])).toBe(true)
  })
})

describe('memory per action, bounded', () => {
  /** An unsigned chain of real-sized hops: memory does not care about signatures. One openings string shared, so the test itself stays light; each action counts it in full. */
  function bulk(n: number): NostrEvent[] {
    const out: NostrEvent[] = []
    const openings = hex(8_192, 6)
    for (let k = 0; k < n; k++) {
      // Checked by the pool, as a relay's events are: compaction asks for that (soundId).
      out.push(Object.assign({
        id: hex(64, k), pubkey: pk, created_at: 1_000 + k, kind: 3333, content: '', sig: hex(128, k + 1),
        tags: [['A', 'hop'], ['e', hex(64, 1), '', 'genesis'], ['e', hex(64, k + 2), '', 'previous'], ['c', hex(64, k + 3)], ['C', hex(64, k + 4)], ['proof', hex(64, k + 5)], ['mn', hex(16, k)], ['mp', openings], ['X', '1'], ['Y', '2'], ['Z', '3'], ['S', '1-2-3']],
      }, { [verifiedSymbol]: true }) as NostrEvent)
    }
    return out
  }

  for (const n of [20_000, 100_000]) {
    it(`a chain of ${n.toLocaleString('en-US')} keeps under 1.2 KB per action once slim, from about 9 KB`, () => {
      const chain = bulk(n)
      const whole = chain.reduce((t, e) => t + eventBytes(e), 0)
      const { events } = slimmedChain(chain, () => true, () => true, 64)
      const slim = events.reduce((t, e) => t + eventBytes(e), 0)
      expect(whole / n).toBeGreaterThan(8_500)
      expect(slim / n).toBeLessThan(1_200)
    }, 120_000)
  }
})

describe('a catch-up page made compact as it lands (review of #1033, F7)', () => {
  it('only the canonical relay\'s answer, only this identity\'s checked actions, in place', () => {
    const chain = chainOf(5)
    const canonical = { url: 'wss://relay.onosendai.tech', outcome: 'answered', events: chain.slice(1) }
    const other = { url: 'wss://other.test', outcome: 'answered', events: chain.slice(1).map((e) => e) }
    const unchecked = { url: 'wss://relay.onosendai.tech', outcome: 'answered', events: chain.slice(1).map(copy) }
    const n = compactAnswers([canonical, other, unchecked], pk, 'wss://relay.onosendai.tech/', (u) => (u.endsWith('/') ? u : `${u}/`))
    expect(n).toBe(4)
    expect(canonical.events.every((e) => isSlim(e))).toBe(true)
    expect(other.events.some((e) => isSlim(e))).toBe(false)
    expect(unchecked.events.some((e) => isSlim(e))).toBe(false)
  })
})

describe('auditCanonical (review of #1033, M1)', () => {
  it('a COUNT that comes back whole is evidence; a short one is split down to the action the relay lacks', async () => {
    resetCanonicalHeld()
    const ids = Array.from({ length: 300 }, (_, i) => hex(64, i + 7))
    const lacks = new Set([ids[17], ids[250]])
    let asks = 0
    const found = await auditCanonical(pk, ids, async (batch) => { asks++; return batch.filter((id) => !lacks.has(id)).length })
    expect(found).toBe(298)
    expect(canonicalHolds(ids[17])).toBe(false)
    expect(canonicalHolds(ids[250])).toBe(false)
    expect(canonicalHolds(ids[18])).toBe(true)
    expect(asks).toBeLessThan(40)
    resetCanonicalHeld()
    // No answer is no evidence.
    expect(await auditCanonical(pk, ids, async () => null)).toBe(0)
    expect(canonicalHolds(ids[0])).toBe(false)
    resetCanonicalHeld()
  })
})

describe('writing the canonical relay\'s marks (review of #1033, round 3)', () => {
  it('a chain not in rows yet keeps its notes untried; 20,000 notes flush in about a tenth of a second (the old loop took 4.9 s)', async () => {
    resetCanonicalHeld()
    const ids = Array.from({ length: 20_000 }, (_, i) => ({ id: hex(64, i + 11), pubkey: pk }))
    setCanonicalWritable(() => 'wait')
    noteCanonicalHolds(ids)
    await flushCanonicalNotes()
    expect(pendingNotes()).toEqual({ waiting: 20_000, tried: 0 })
    // In rows now; no database here, so every write is refused and every note kept to try again: the bookkeeping is what is timed.
    setCanonicalWritable(() => 'write')
    const t0 = performance.now()
    await flushCanonicalNotes()
    const ms = performance.now() - t0
    expect(pendingNotes()).toEqual({ waiting: 20_000, tried: 20_000 })
    expect(ms).toBeLessThan(150)
    resetCanonicalHeld()
  })

  it('a chain this page never keeps in rows notes nothing and keeps nothing', async () => {
    resetCanonicalHeld()
    setCanonicalWritable(() => 'drop')
    const ids = Array.from({ length: 50 }, (_, i) => ({ id: hex(64, i + 99), pubkey: pk }))
    noteCanonicalHolds(ids)
    expect(canonicalHolds(ids[0].id)).toBe(false)
    expect(pendingNotes()).toEqual({ waiting: 0, tried: 0 })
    // Notes kept from before the rows were turned off are let go at the next flush.
    setCanonicalWritable(() => 'wait')
    noteCanonicalHolds(ids)
    setCanonicalWritable(() => 'drop')
    await flushCanonicalNotes()
    expect(pendingNotes()).toEqual({ waiting: 0, tried: 0 })
    resetCanonicalHeld()
  })
})
