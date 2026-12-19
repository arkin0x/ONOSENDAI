/**
 * chainDistance.test.ts: CHAIN by distance (movement anchoring D2, arkinox,
 * RULED 2026-12-18). A walk now publishes a hop when it stops, every 10 s and
 * at walls, not every second and a half, so counting actions would rank a
 * walker lower for the same walk. The CHAIN badge counts the gibsons a chain
 * moved (the sum of its hops' straight lengths), not its events; its tiers
 * are converted once (CHAIN_BADGE_GIBSONS) so a level earned by actions maps
 * to the same level by distance.
 */
import { describe, expect, it } from 'vitest'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { enterHyperspaceTemplate, positionHex, spawnTemplate, type NostrEvent } from '../events'
import { CHAIN_BADGE_ACTIONS, CHAIN_BADGE_GIBSONS, MEDIAN_HOP_GIBSONS, bestChainDistance, chainBadgeTier, chainDistance, hopGibsons, keyChains } from '../countingRules'
import { ZERO, hopEvent, nextId } from './chainFixtures'

const T = 1_790_000_000
const key = (): string => getPublicKey(generateSecretKey())

/** A key's spawn at `t`, then hops to each of `steps` (offsets from home, gibsons), one a second. */
function chainOf(pk: string, t: number, steps: Array<[number, number, number]>): NostrEvent[] {
  const home = coordToXyz(hexToCoord(pk))
  const at = ([dx, dy, dz]: [number, number, number]) => ({ x: home.x + BigInt(dx), y: home.y + BigInt(dy), z: home.z + BigInt(dz) })
  const spawn: NostrEvent = { ...spawnTemplate(pk, t), id: nextId(), pubkey: pk, sig: '0'.repeat(128) }
  const out = [spawn]
  steps.forEach((s, i) => {
    const c = i === 0 ? pk : positionHex(at(steps[i - 1]), home.plane)
    out.push(hopEvent({ pubkey: pk, createdAt: t + i + 1, genesisId: spawn.id, previousId: out[i].id, c, to: at(s), plane: home.plane }))
  })
  return out
}

describe('chainDistance: the gibsons a chain moved', () => {
  it('sums each hop’s straight length, from where the chain stood to where the hop took it', () => {
    const pk = key()
    // 3 along x, then a 3-4-5 diagonal, then 2 back along y.
    const c = chainOf(pk, T, [[3, 0, 0], [6, 4, 0], [6, 2, 0]])
    expect(chainDistance(c, pk)).toBeCloseTo(3 + 5 + 2, 9)
  })

  it('the same walk, published as many short hops or a few long ones, is the same distance in a straight line', () => {
    const a = key()
    const b = key()
    const many = chainOf(a, T, Array.from({ length: 10 }, (_, i) => [i + 1, 0, 0] as [number, number, number]))
    const few = chainOf(b, T, [[10, 0, 0]])
    expect(chainDistance(many, a)).toBe(10)
    expect(chainDistance(few, b)).toBe(10)
  })

  it('a spawn alone, and a chain of no hops, moved nothing', () => {
    const pk = key()
    expect(chainDistance(chainOf(pk, T, []), pk)).toBe(0)
    expect(chainDistance([], pk)).toBe(0)
  })

  it('an enter-hyperspace is no distance: only hops and sidesteps move you', () => {
    const pk = key()
    const spawn: NostrEvent = { ...spawnTemplate(pk, T), id: nextId(), pubkey: pk, sig: '0'.repeat(128) }
    const board: NostrEvent = { ...enterHyperspaceTemplate({ createdAt: T + 1, genesisId: spawn.id, previousId: spawn.id, coordHex: pk, proofHash: ZERO }), id: nextId(), pubkey: pk, sig: '0'.repeat(128) }
    expect(chainDistance([spawn, board], pk)).toBe(0)
  })

  it('stops where the chain stops: a hop after a break adds nothing, a fork counts nothing', () => {
    const pk = key()
    const c = chainOf(pk, T, [[3, 0, 0], [6, 0, 0]])
    const wrong = hopEvent({ pubkey: pk, createdAt: T + 9, genesisId: c[0].id, previousId: c[2].id, c: pk, to: { x: 9n, y: 9n, z: 9n } })
    expect(chainDistance([...c, wrong], pk)).toBe(6)
    const fork = hopEvent({ pubkey: pk, createdAt: T + 9, genesisId: c[0].id, previousId: c[1].id, c: c[2].tags.find((t) => t[0] === 'c')![1], to: { x: 1n, y: 2n, z: 3n } })
    expect(chainDistance([...c, fork], pk)).toBe(0)
  })

  it('the current chain only: a respawn starts again from 0, and the best chain keeps what it reached', () => {
    const pk = key()
    const first = chainOf(pk, T, [[40, 0, 0]])
    const again = chainOf(pk, T + 100, [[5, 0, 0]])
    expect(chainDistance([...first, ...again], pk)).toBe(5)
    expect(bestChainDistance([...first, ...again], pk)).toBe(40)
    expect(keyChains([...first, ...again], pk).chainDistance).toBe(5)
  })

  it('hopGibsons: the straight length between two places, in gibsons', () => {
    expect(hopGibsons({ x: 0n, y: 0n, z: 0n }, { x: 3n, y: 4n, z: 0n })).toBe(5)
    expect(hopGibsons({ x: 2n ** 80n, y: 0n, z: 0n }, { x: 2n ** 80n + 12n, y: 0n, z: 0n })).toBe(12)
  })
})

describe('CHAIN badge tiers, converted once from actions to gibsons', () => {
  it('each action tier times the median hop (2 gibsons), so a level earned by actions is the same level by distance', () => {
    expect(MEDIAN_HOP_GIBSONS).toBe(2)
    expect(CHAIN_BADGE_ACTIONS).toEqual([10, 100, 1000])
    expect(CHAIN_BADGE_GIBSONS).toEqual(CHAIN_BADGE_ACTIONS.map((n) => n * MEDIAN_HOP_GIBSONS))
  })

  it('chainBadgeTier: the highest tier reached by either measure, so no level earned by actions is lost', () => {
    expect(chainBadgeTier(0, 0)).toBe(0)
    expect(chainBadgeTier(19, 9)).toBe(0)
    expect(chainBadgeTier(20, 1)).toBe(1)
    expect(chainBadgeTier(5, 100)).toBe(2)
    expect(chainBadgeTier(2000, 1)).toBe(3)
    // A chain that reached 1,000 actions before anchoring keeps its top tier, whatever its distance.
    expect(chainBadgeTier(300, 1000)).toBe(3)
  })
})
