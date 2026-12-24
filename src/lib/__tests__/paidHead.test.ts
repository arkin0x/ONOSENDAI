/** What proves that the move a paid job was bought from has lost its place, and what does not (lib/paidHead.ts). */
import { describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { hopTemplate, spawnTemplate, type NostrEvent } from '../events'
import { boughtAt, headLost, readBoughtAt } from '../paidHead'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const home = coordToXyz(hexToCoord(pk))
const spawnOf = (at: number, key = sk): NostrEvent => finalizeEvent(spawnTemplate(getPublicKey(key), at), key) as NostrEvent
const moveAfter = (genesis: NostrEvent, previous: NostrEvent, at: number, dx: bigint): NostrEvent => finalizeEvent(hopTemplate({
  createdAt: at, genesisId: genesis.id, previousId: previous.id, prevCoordHex: pk, to: { x: home.x + dx, y: home.y, z: home.z }, plane: home.plane, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: '00',
}), sk) as NostrEvent

const spawn = spawnOf(1_000)
const base = moveAfter(spawn, spawn, 1_001, 1n)
const x1 = moveAfter(spawn, base, 1_002, 2n)
const x2 = moveAfter(spawn, x1, 1_003, 3n)
const y = moveAfter(spawn, base, 1_002, 5n)
const y2 = moveAfter(spawn, y, 1_004, 6n)
const next = moveAfter(spawn, x2, 1_004, 7n)
const on = (...events: NostrEvent[]) => (id: string): boolean => events.some((e) => e.id === id)
/** Bought at x2, with x1 and x2 on no relay yet. */
const bought = boughtAt([spawn, base, x1, x2], x2.id, on(spawn, base))!

describe('where a job was bought', () => {
  it('is the move and those before it that no relay had, down to the one they follow', () => {
    expect(bought).toEqual({ genesisId: spawn.id, at: 1_003, line: [x2.id, x1.id, base.id] })
  })
  it('names the one before it when the relays have them all', () => {
    expect(boughtAt([spawn, base, x1, x2], x2.id, () => true)?.line).toEqual([x2.id, x1.id])
  })
  it('is a spawn alone, or nothing for a move not in hand', () => {
    expect(boughtAt([spawn], spawn.id, () => false)).toEqual({ genesisId: spawn.id, at: 1_000, line: [spawn.id] })
    expect(boughtAt([spawn], x2.id, () => false)).toBeUndefined()
  })
  it('is read back as it was kept, and never half', () => {
    expect(readBoughtAt(JSON.parse(JSON.stringify(bought)))).toEqual(bought)
    for (const bad of [undefined, null, {}, { ...bought, line: [] }, { ...bought, line: [1] }, { ...bought, at: 'x' }]) expect(readBoughtAt(bad)).toBeUndefined()
  })
})

describe('whether it has lost its place', () => {
  const lost = (events: NostrEvent[], has: (id: string) => boolean, at: typeof bought | null = bought): boolean => headLost(pk, x2.id, at ?? undefined, events, has)

  it('another line in hand proves nothing while no relay has it', () => {
    expect(lost([spawn, base, y, y2], on(spawn, base))).toBe(false)
    expect(lost([spawn, base], () => true)).toBe(false)
    expect(lost([], () => true)).toBe(false)
  })
  it('its own line on the relays proves nothing against it', () => {
    expect(lost([spawn, base, x1, x2], () => true)).toBe(false)
  })
  it('a relay has the move after it: your chain went on', () => {
    expect(lost([spawn, base, x1, x2, next], on(next))).toBe(true)
    expect(lost([spawn, base, x1, x2, next], on(spawn, base, x1, x2))).toBe(false)
    // Told without the place too.
    expect(lost([spawn, base, x1, x2, next], on(next), null)).toBe(true)
  })
  it('a relay has a newer spawn: that chain ended', () => {
    const later = spawnOf(2_000)
    expect(lost([later], on(later))).toBe(true)
    expect(lost([later], () => false)).toBe(false)
    // An older one ends nothing, nor does somebody else's.
    const older = spawnOf(900), other = spawnOf(2_000, generateSecretKey())
    expect(lost([older, other], () => true)).toBe(false)
  })
  it('a relay has another move from the same place, or from one before it on its line, whether or not it has this one', () => {
    const beside = moveAfter(spawn, x1, 1_003, 9n)
    for (const other of [y, beside]) {
      expect(lost([spawn, base, other], on(other))).toBe(true)
      expect(lost([spawn, base, x1, x2, other], on(other, x1, x2))).toBe(true)
      expect(lost([spawn, base, other], on(spawn, base))).toBe(false)
    }
  })
  it('a record without its place waits', () => {
    expect(lost([spawn, base, y, y2], () => true, null)).toBe(false)
  })
})
