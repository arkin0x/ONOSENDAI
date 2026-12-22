/**
 * smashWarningMaterials.test.ts - every case of smashWarning.test.ts again, with the materials on: their recipes come
 * from the game's own list (knownBuilds.ts gameBuilds), so one added later is tested here by itself.
 */
import '../../../test/materialsOn'
import './smashWarning.test'
import { expect, it } from 'vitest'
import { MATERIAL_RECIPES } from '../../materials/materialRecipes'
import { gameBuilds } from '../knownBuilds'
import { arrangementMiss, nearMiss, nearMissLine } from '../nearMiss'
import { arrangementFrom } from '../arrangement'
import { cellAt } from '../format'

it("the materials are on, every one of their recipes in the game's list", () => {
  expect(MATERIAL_RECIPES.length).toBeGreaterThan(0)
  for (const m of MATERIAL_RECIPES) expect(gameBuilds().some((b) => b.arrangement === m.recipe && b.name === m.title), m.title).toBe(true)
})

it('two Lenses are "two Lens builds", and one beside a Coil "a Lens build"', () => {
  const column = (title: string, x: number): Array<{ at: [number, number, number]; id: number }> => {
    const { recipe } = MATERIAL_RECIPES.find((m) => m.title === title)!
    return [...recipe.cells].map((id, i) => { const [cx, cy, cz] = cellAt(recipe.size, i); return { at: [cx + x, cy, cz], id } })
  }
  const line = (blocks: Array<{ at: [number, number, number]; id: number }>): string => nearMissLine(arrangementMiss(arrangementFrom(blocks)!)!)
  expect(line([...column('Lens', 0), ...column('Lens', 1)])).toBe('No Lens. Not air gapped: two Lens builds touching each other.')
  expect(line([...column('Lens', 0), ...column('Coil', 1)])).toMatch(/a Lens build/)
  expect(line([...column('Lens', 0), ...column('Coil', 1)])).toMatch(/a Coil build/)
  expect(nearMiss(() => 0, [0, 0, 0])).toBeNull()
})
