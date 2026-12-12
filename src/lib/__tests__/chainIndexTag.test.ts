/**
 * chainIndexTag.test.ts - the chain index tag `N` of cyberspace spec §8.14
 * (cyberspace #142), as this client reads chains: a hint the chain rules
 * never read. A writer SHOULD add it and may not, so other clients' chains
 * will carry it on some actions, on all, or on none, with values right,
 * wrong, malformed or repeated, and each of those chains must resolve exactly
 * as the same chain without it: the same actions, roles, breaks and head.
 * This client does not write `N` yet (a SHOULD; see the PR); this is the
 * reader's half, which is a MUST.
 */

import { describe, it, expect } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { buildChain, chainHead, firstBreak, positionHex, spawnTemplate, type NostrEvent } from '../events'
import type { Position } from '../space'
import { ZERO, actionEvent } from './chainFixtures'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const home = coordToXyz(hexToCoord(pk))
const plane = home.plane
const at = (dx: bigint): Position => ({ x: home.x + dx, y: home.y, z: home.z })

/** spawn, then `n` hops of one gibson each along x, every action given `nTags(i)` (i = its position, 0 the spawn). */
function chain(n: number, nTags: (i: number) => string[][]): NostrEvent[] {
  const base = spawnTemplate(pk, 1_000)
  const spawn = finalizeEvent({ ...base, tags: [...base.tags, ...nTags(0)] }, sk) as unknown as NostrEvent
  const out: NostrEvent[] = [spawn]
  for (let i = 1; i <= n; i++) {
    const prev = out[i - 1]
    out.push(actionEvent({
      pubkey: pk, createdAt: 1_000 + i * 10, genesisId: spawn.id, previousId: prev.id, name: 'hop', c: i === 1 ? pk : positionHex(at(BigInt(i - 1)), plane),
      C: at(BigInt(i)), plane, tags: [['proof', ZERO], ['mn', '0'.repeat(16)], ['mp', '00'], ...nTags(i)],
    }))
  }
  return out
}

/** What resolution says of a chain, with ids left out (each chain's events have their own). */
function verdict(events: NostrEvent[]): unknown {
  const built = buildChain([...events].reverse())
  const head = chainHead(built)
  return { rows: built.map((r) => [r.type, r.role, r.breaks ?? null]), head: head ? { position: head.position, coordHex: head.coordHex } : null, firstBreak: firstBreak(built) }
}

describe('the chain index tag N is a hint the chain rules never read (§8.14)', () => {
  const plain = verdict(chain(6, () => []))

  it('a chain without N resolves to its last hop, unbroken, as before', () => {
    expect(plain).toMatchObject({ head: { position: at(6n) }, firstBreak: null })
  })

  it('N on every action, with its true value (spawn 0, then previous + 1): the same chain', () => {
    expect(verdict(chain(6, (i) => [['N', String(i)]]))).toEqual(plain)
  })

  it('mixed, and starting partway with no N=0 on the spawn: the same chain (readers MUST tolerate gaps)', () => {
    expect(verdict(chain(6, (i) => (i % 2 ? [['N', String(i)]] : [])))).toEqual(plain)
    expect(verdict(chain(6, (i) => (i >= 4 ? [['N', String(i)]] : [])))).toEqual(plain)
  })

  it('wrong, malformed and repeated values: the same chain (a verifier MUST NOT reject for them)', () => {
    expect(verdict(chain(6, (i) => [['N', String(100 - i)]]))).toEqual(plain)
    expect(verdict(chain(6, (i) => [['N', ['01', '-1', ' 2', 'x', '', '3.0', '4'][i]]]))).toEqual(plain)
    expect(verdict(chain(6, (i) => [['N', String(i)], ['N', String(i)], ['N', '9']]))).toEqual(plain)
    expect(verdict(chain(6, () => [['N']]))).toEqual(plain)
  })
})
