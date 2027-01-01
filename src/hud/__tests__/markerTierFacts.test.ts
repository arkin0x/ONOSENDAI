/**
 * markerTierFacts.test.ts - the placing card's facts under the size row say who can read the name each size gives
 * (owner, 2027-01-01: "somewhere here it should say that the amber markers are public/globally visible"), in the
 * Region Marker blueprint's READ BY words, as facts: no instruction, American spelling, no em dash.
 */
import { describe, expect, it } from 'vitest'
import { tierFacts, type TierChoice } from '../MarkerTierPicker'
import { MARKER_TIERS, READ_BY_PUBLIC, READ_BY_SEALED, isPublicTier, readByWords } from '../../lib/marker/markerTiers'

const choice = (tier: number, over: Partial<TierChoice> = {}): TierChoice => ({ tier, open: true, named: null, proof: null, ...over })

describe('who reads the name, on the placing card', () => {
  it('says PUBLIC for the amber sizes and SEALED for the rest, in the blueprint\'s READ BY words', () => {
    for (const t of MARKER_TIERS) {
      const { reach } = tierFacts(choice(t))
      if (isPublicTier(t)) expect(reach).toBe('PUBLIC · ANYONE, FROM ANYWHERE IN CYBERSPACE')
      else expect(reach).toBe('SEALED · ONLY PEOPLE WHO HAVE BEEN INSIDE THE REGION')
      expect(readByWords(t)).toBe(isPublicTier(t) ? READ_BY_PUBLIC : READ_BY_SEALED)
    }
    expect(MARKER_TIERS.filter(isPublicTier)).toEqual([20, 24, 30])
  })

  it('says it whatever else the card says: locked, desktop only, named, or a proof', () => {
    const cases: TierChoice[] = [
      choice(8, { open: false }),
      choice(30, { proof: { seconds: 111_600, browserCan: false } }),
      choice(12, { named: 'Quiet Stacks' }),
      choice(20, { proof: { seconds: 56, browserCan: true } }),
    ]
    for (const c of cases) expect(tierFacts(c).reach.startsWith(isPublicTier(c.tier) ? 'PUBLIC · ' : 'SEALED · ')).toBe(true)
  })

  it('is a fact, not an instruction: no em dash, no "tap" or "you can"', () => {
    for (const t of MARKER_TIERS) {
      const { reach } = tierFacts(choice(t))
      expect(reach).not.toMatch(/\u2014|\bTAP\b|YOU CAN|CLICK/)
    }
  })
})
