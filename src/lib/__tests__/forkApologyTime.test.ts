/**
 * forkApologyTime.test.ts - a fork is owed the fork rule's apology by when it came to be, not by when its spawn was
 * signed (review of #1582; coordinator's ruling of 12-25): the broken chain notice (apologyFor) and the skull
 * (stopIsLaterRule) agree.
 *
 * buildChain puts the fork on the spawn row, so reading the spawn's own time apologized to someone who spawned before
 * 2026-10-08 and forked long after, and left them no skull.
 */

import { describe, expect, it } from 'vitest'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { FORK_RULE, buildChain, positionHex, spawnTemplate, type NostrEvent } from '../events'
import { apologyFor, breakCause, stopIsLaterRule } from '../chainBreak'
import { hopEvent, nextId } from './chainFixtures'

const DAY = 86_400
const RULE = FORK_RULE.effectiveAt

function forkedChain(spawnAt: number, branchesAt: [number, number]) {
  const pk = getPublicKey(generateSecretKey())
  const home = coordToXyz(hexToCoord(pk))
  const at = (dx: bigint) => ({ x: home.x + dx, y: home.y, z: home.z })
  const spawn: NostrEvent = { ...spawnTemplate(pk, spawnAt), id: nextId(), pubkey: pk, sig: '0'.repeat(128) }
  const hop1 = hopEvent({ pubkey: pk, createdAt: spawnAt + 10, genesisId: spawn.id, previousId: spawn.id, c: pk, to: at(1n), plane: home.plane })
  const a = hopEvent({ pubkey: pk, createdAt: branchesAt[0], genesisId: spawn.id, previousId: hop1.id, c: positionHex(at(1n), home.plane), to: at(2n), plane: home.plane })
  const b = hopEvent({ pubkey: pk, createdAt: branchesAt[1], genesisId: spawn.id, previousId: hop1.id, c: positionHex(at(1n), home.plane), to: at(3n), plane: home.plane })
  return buildChain([spawn, hop1, a, b])
}

describe('a fork is dated by when it came to be', () => {
  it('records when the second branch was signed', () => {
    const chain = forkedChain(RULE - DAY, [RULE + 30 * DAY, RULE + 29 * DAY])
    expect(chain[0].fork?.at).toBe(RULE + 30 * DAY)
  })

  it('a spawn before the rule whose chain forks after it: no apology, and the fork is its own (a skull)', () => {
    const chain = forkedChain(RULE - DAY, [RULE + 29 * DAY, RULE + 30 * DAY])
    expect(chain[0].fork).toBeDefined()
    expect(breakCause(chain[0])).toBeNull()
    expect(apologyFor(chain[0])).toBeNull()
    expect(stopIsLaterRule({ source: 'rules', action: chain[0] })).toBe(false)
  })

  it('a fork that came to be before the rule: the apology, and no skull', () => {
    const chain = forkedChain(RULE - 3 * DAY, [RULE - 2 * DAY, RULE - DAY])
    expect(breakCause(chain[0])).toMatchObject({ kind: 'spec-change' })
    expect(apologyFor(chain[0])).toMatch(/^We are sorry/)
    expect(stopIsLaterRule({ source: 'rules', action: chain[0] })).toBe(true)
  })

  it('one branch before the rule and one after: the fork came to be after it, so no apology', () => {
    const chain = forkedChain(RULE - 3 * DAY, [RULE - 2 * DAY, RULE + DAY])
    expect(apologyFor(chain[0])).toBeNull()
    expect(stopIsLaterRule({ source: 'rules', action: chain[0] })).toBe(false)
  })
})
