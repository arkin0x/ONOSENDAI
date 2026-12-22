/**
 * materialsClosed.test.ts: the materials switched off again (lib/materials/released.ts). A material's recipe struck then
 * would make nothing, so it stays standing and nothing is spent (lib/blueprint/smashRun.ts strike); any other build
 * goes as ever.
 */

import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
}
vi.mock('../../lib/materials/released', () => ({ MATERIALS_RELEASED: false, materialsOn: () => false, materialsSwitched: () => false, MATERIALS_WORKER: 'materials' }))

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { terrainSession, useTerrain } from '../useTerrain'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { MATERIALS_CLOSED_LINE, strike } from '../../lib/blueprint/smashRun'
import { MATERIAL_RECIPES } from '../../lib/materials/materialRecipes'
import { flareRecipeOf } from '../../lib/flare/flareRecipe'
import type { Arrangement } from '../../lib/blueprint/format'

const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const cellsOf = (a: Arrangement): Array<[number, number, number, number]> => { const out: Array<[number, number, number, number]> = []; const [w, h, d] = a.size; let i = 0; for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) { const id = a.cells[i++]; if (id) out.push([12 + x, 12 + y, 12 + z, id]) } return out }

it('a material\'s recipe, and a flare of one, stay standing; any other build is spent as ever', async () => {
  useWalk.setState({ gravity: false })
  useCyberspace.setState({ identity: { pubkey: 'e'.repeat(64), npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null })
  await T().enter()
  await T().survey(chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0)))
  const w = terrainSession!.world
  /** It alone in open air; how many of its blocks stand after the strike. */
  const struck = async (cells: Array<[number, number, number, number]>, bare: boolean): Promise<number> => {
    for (let x = 8; x < 24; x++) for (let y = 8; y < 24; y++) for (let z = 8; z < 24; z++) w.setCs(x, y, z, 0)
    for (const [x, y, z, id] of cells) w.setCs(x, y, z, id)
    await strike([cells[0][0], cells[0][1], cells[0][2]], bare)
    return cells.filter(([x, y, z, id]) => w.blockCs(x, y, z) === id).length
  }
  for (const m of MATERIAL_RECIPES) {
    const cells = cellsOf(m.recipe)
    expect(await struck(cells, m.cardId !== 'game:hullplate-bulk'), m.title).toBe(cells.length)
    expect(T().message).toBe(MATERIALS_CLOSED_LINE)
  }
  const flare = cellsOf(flareRecipeOf(67))
  expect(await struck(flare, false)).toBe(flare.length)
  expect(await struck([[12, 12, 12, 1], [12, 13, 12, 2]], true)).toBe(0)
}, 60_000)
