import { existsSync, readFileSync, statSync } from 'node:fs'
import { bytesToHex } from '@noble/hashes/utils.js'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../loadModel', async () => ({ loadVoidsiren: async () => (await import('../model')).voidsirenParts(true) }))

import { VIEW_MAX_CHARS, isPrize } from '../../blueprint/format'
import { VOIDSIREN_GIFT, gameGifts } from '../../blueprint/gameBlueprint'
import { LATER_NAME, TOOL_CARD_ORDER, VOIDSIREN_CARD_ID, VOIDSIREN_NO_DEPLOY, gameNoDeploy, gamePrizeName, toolName, toolWhat } from '../../blueprint/gameCard'
import { keyOf } from '../../blueprint/keyClient'
import { CARD_BUILDS, GAME_BUILDS } from '../../blueprint/knownBuilds'
import { sameArrangement } from '../../blueprint/recipes'
import { toyGeometryFor, toyGeometryLater, toyModelFor } from '../../blueprint/toyModel'
import { isHiddenLookup } from '../../blueprint/hiddenRecipes'
import { VOIDPEARL, VOIDSIREN_KEY_HEX, VOIDSIREN_LOOKUP, VOIDSIREN_NAME, VOIDSIREN_RECIPE } from '../recipe'

describe('the Voidsiren recipe', () => {
  it('is 64 blocks in 5 by 2 by 12, each kind as many as was drawn', () => {
    const n: Record<number, number> = {}
    for (const id of VOIDSIREN_RECIPE.cells) if (id) n[id] = (n[id] ?? 0) + 1
    expect(VOIDSIREN_RECIPE.size).toEqual([5, 2, 12])
    expect(n).toEqual({ 9: 28, 13: 16, 10: 12, 40: 3, 42: 2, [VOIDPEARL]: 3 })
    // In one piece, so one smash gathers all of it.
    const { size: [w, h, d], cells } = VOIDSIREN_RECIPE, at = (x: number, y: number, z: number): number => (x < 0 || y < 0 || z < 0 || x >= w || y >= h || z >= d ? -1 : x + w * (z + d * y))
    const first = cells.findIndex((id) => id > 0), seen = new Set([first]), queue = [first]
    while (queue.length) {
      const i = queue.pop()!, x = i % w, z = Math.floor(i / w) % d, y = Math.floor(i / (w * d))
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const j = at(x + dx, y + dy, z + dz); if (j >= 0 && cells[j] && !seen.has(j)) { seen.add(j); queue.push(j) } }
    }
    expect(seen.size).toBe(64)
  })
  it('its key and lookup are the real ones, and no other recipe is it', async () => {
    const k = await keyOf(VOIDSIREN_RECIPE)
    expect([bytesToHex(k.key), k.lookup]).toEqual([VOIDSIREN_KEY_HEX, VOIDSIREN_LOOKUP])
    expect(isHiddenLookup(VOIDSIREN_LOOKUP)).toBe(false)
    for (const b of [...GAME_BUILDS, ...CARD_BUILDS]) expect(sameArrangement(b.arrangement, VOIDSIREN_RECIPE)).toBe(b.name === VOIDSIREN_NAME)
  }, 30_000)
  it('its card and its prize say its name and never another tool\'s', () => {
    const { prize } = VOIDSIREN_GIFT
    expect(gameGifts()).toContain(VOIDSIREN_GIFT)
    expect(new Set(gameGifts().map((g) => g.lookAt)).size).toBeGreaterThan(1)
    expect([isPrize(prize), gamePrizeName(VOIDSIREN_CARD_ID), gameNoDeploy({ record: { id: VOIDSIREN_CARD_ID } }), toolName(prize as never)]).toEqual([true, VOIDSIREN_NAME, VOIDSIREN_NO_DEPLOY, VOIDSIREN_NAME])
    expect(toolWhat(prize as never)).toContain('Voidsiren')
    expect(toolName({ type: 'tool', tool: 'one-from-later' })).toBe(LATER_NAME)
    expect(TOOL_CARD_ORDER).toContain(VOIDSIREN_CARD_ID)
  })
  it('its pictures are there, each short enough for a card', () => {
    for (const v of ['iso', 'x', 'y', 'z']) {
      const f = `src/assets/voidsiren-card-${v}.webp`
      expect(existsSync(f), f).toBe(true)
      expect(readFileSync(f).subarray(8, 12).toString()).toBe('WEBP')
      expect('data:image/webp;base64,'.length + 4 * Math.ceil(statSync(f).size / 3)).toBeLessThanOrEqual(VIEW_MAX_CHARS)
    }
  })
  it('its toy is its own shape, coloured, and no other tool\'s', async () => {
    const prize = VOIDSIREN_GIFT.prize as never
    expect([toyModelFor(prize), toyGeometryFor(prize)]).toEqual([null, null])
    const g = await toyGeometryLater(prize)!()
    expect(g.positions.length).toBeGreaterThan(9000)
    expect(g.colors.length).toBe(g.positions.length)
    expect(g.colors.every((c) => c >= 0 && c <= 1)).toBe(true)
    expect(Math.max(...g.index.slice(0, 1000))).toBeLessThan(g.positions.length / 3)
  })
})
