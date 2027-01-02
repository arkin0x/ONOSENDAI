/**
 * blueprintCopy.test.ts - what the game's blueprints say where DEPLOY would be (owner, 2027-01-01): no card says
 * "Everyone gets this one" any more, and the Beacon Flare's line is the owner's, word for word.
 */

import { describe, expect, it } from 'vitest'
import * as card from '../gameCard'
import { gameGifts, AMMO_CAN_GIFT, MARKER_GIFT, SALVAGE_GIFTS, SHIP_GIFTS, VOIDSIREN_GIFT, QUARRY_PLUS_GIFT } from '../gameBlueprint'
import { MATERIAL_GIFTS, WELL_CORE_GIFTS, WELL_GIFT } from '../../materials/materialGifts'
import { SHIP_KINDS, shipByCard } from '../../ships/shipDef'

/** Every game card this build knows, whatever is switched on here. */
const everyCard = (): string[] => [...new Set([
  ...gameGifts(), ...SHIP_GIFTS, ...MATERIAL_GIFTS, ...WELL_CORE_GIFTS, WELL_GIFT, AMMO_CAN_GIFT, VOIDSIREN_GIFT, MARKER_GIFT, QUARRY_PLUS_GIFT, ...SALVAGE_GIFTS,
].map((g) => g.cardId).concat(SHIP_KINDS.map((k) => k.cardId), card.TOOL_CARD_ORDER))]

describe("the game's blueprint descriptions", () => {
  it('none says "Everyone gets this one", in any case or wording of it', () => {
    const ids = everyCard()
    expect(ids.length).toBeGreaterThan(30)
    for (const id of ids) {
      const line = card.gameNoDeploy({ record: { id } })
      expect(line, id).not.toMatch(/everyone (gets|has) this/i)
      expect(line.trim().length, id).toBeGreaterThan(0)
    }
    // The lines kept as constants too, whether or not a card uses them now.
    for (const [name, v] of Object.entries(card)) if (typeof v === 'string' && /NO_DEPLOY$/.test(name)) expect(v, name).not.toMatch(/everyone (gets|has) this/i)
    expect(card.materialNoDeploy('A lamp.')).toBe('A lamp.')
  })

  it("the Beacon Flare's is the owner's line, exactly", () => {
    const flare = 'Light a signal that everyone in cyberspace sees for 10 minutes. Customize the color with a rare block.'
    expect(card.FLARE_NO_DEPLOY).toBe(flare)
    expect(card.gameNoDeploy({ record: { id: card.FLARE_CARD_ID } })).toBe(flare)
  })

  it('the rest keep their own words, only the sentence taken off the front', () => {
    expect(card.gameNoDeploy({ record: { id: card.COMPILER_CARD_ID } })).toBe('The Compiler can smash a 16x16x16 blueprint build with speed and style.')
    expect(card.gameNoDeploy({ record: { id: card.POD_CARD_ID } })).toBe('The Swarm Pod fires missiles at whatever you aim at.')
    expect(card.gameNoDeploy({ record: { id: card.MISSILE_CARD_ID } })).toBe('Fifty missiles for the Swarm Pod.')
    expect(card.gameNoDeploy({ record: { id: card.AURORA_CARD_ID } })).toBe('Place the Aurora and it colors the sky of the h12 region you are in.')
    expect(card.gameNoDeploy({ record: { id: card.MARKER_CARD_ID } })).toBe(card.MARKER_WHAT)
    for (const id of new Set(SHIP_KINDS.map((k) => k.cardId))) expect(card.gameNoDeploy({ record: { id } }), id).toBe(shipByCard(id)!.about ?? card.SHIP_NO_DEPLOY)
  })
})
