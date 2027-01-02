/**
 * draw.test.ts: the blueprint drawings (lib/blueprint/draw.ts), on a stand-in
 * 2D context that records its calls (jsdom has no canvas):
 *
 * - the isometric view paints back to front, and a cutaway drops the front quarter;
 * - each view along an axis shows the first block met, with its depth, in the
 *   sheet's layout (sun side at the bottom from above, on the left from +X);
 * - hasInterior: a sealed hollow or a buried block, never an open cup;
 * - showsCutaway: every game blueprint gets its layers, the Missile Battery's as DECK-0010 §8.13 builds it;
 * - a tap names the front-most block under it;
 * - the compass turned to look from the sun puts the black sun at its centre.
 */
import { describe, expect, it } from 'vitest'
import { axisGrid, buriedCells, drawCompass, drawIso, drawSection, enclosedEmpty, hasInterior, isoCanvas, isoHit, isoLayout, isoPad, isoOrder, isoPoint, ICON_SIDE, PIECE_MIN_UNIT, showsCutaway, SUN_CORE, type TileImages } from '../draw'
import { cellAt, cellIndex, fullView, type FinderView } from '../format'
import { AURORA_RECIPE, GLOWCORE } from '../../aurora/auroraRecipe'
import { GAME_GIFTS } from '../gameBlueprint'
import { greyOf, materialTint } from '../../materials/materialTints'
import { ISO_SHEET, isoSheetPoint } from '../../materials/pieceIso'
import { PIECE_ISO } from '../../materials/pieceIso.gen'
import { KINDS, blockKind, isMade } from '../../terrain/blocks'
import { MISSILE_BATTERY_RECIPE } from '../recipes'

type Call = { fn: string; args: unknown[]; state: Record<string, unknown> }

/** A 2D context that records every call, with the style it was made under. */
function fakeCtx(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = []
  const state: Record<string, unknown> = {}
  const gradient = { addColorStop: () => {} }
  const ctx = new Proxy(state, {
    get(target, key: string) {
      if (key in target) return target[key]
      return (...args: unknown[]) => {
        calls.push({ fn: key, args, state: { ...target } })
        return key === 'createRadialGradient' || key === 'createLinearGradient' ? gradient : undefined
      }
    },
    set(target, key: string, value) { target[key] = value; return true },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, calls }
}

/** A view of a box from cells: [x, y, z, id], id 0 for a hidden (smoke) block. */
function viewOf(size: [number, number, number], cells: Array<[number, number, number, number]>): FinderView {
  const occupied = new Array<boolean>(size[0] * size[1] * size[2]).fill(false)
  const revealed = new Map<number, number>()
  for (const [x, y, z, id] of cells) {
    const i = cellIndex(size, x, y, z)
    occupied[i] = true
    if (id) revealed.set(i, id)
  }
  return { size, occupied, revealed }
}

function solid(size: [number, number, number], id = 1, skip?: (x: number, y: number, z: number) => boolean): FinderView {
  const cells: Array<[number, number, number, number]> = []
  for (let y = 0; y < size[1]; y++) for (let z = 0; z < size[2]; z++) for (let x = 0; x < size[0]; x++) if (!skip?.(x, y, z)) cells.push([x, y, z, id])
  return viewOf(size, cells)
}

describe('isometric painter order', () => {
  it('draws back to front: every cell before the ones nearer the viewer', () => {
    const v = solid([3, 3, 3])
    const order = isoOrder(v)
    expect(order).toHaveLength(27)
    // Seen from the (+X, +Y, -Z) corner: (0, 0, 2) is furthest, (2, 2, 0) nearest.
    expect(order[0]).toBe(cellIndex(v.size, 0, 0, 2))
    expect(order[26]).toBe(cellIndex(v.size, 2, 2, 0))
    const pos = new Map(order.map((i, k) => [i, k]))
    for (const i of order) {
      const [x, y, z] = cellAt(v.size, i)
      for (const [dx, dy, dz] of [[1, 0, 0], [0, 1, 0], [0, 0, -1]]) {
        const nx = x + dx, ny = y + dy, nz = z + dz
        if (nx < 3 && ny < 3 && nz >= 0) expect(pos.get(i)!).toBeLessThan(pos.get(cellIndex(v.size, nx, ny, nz))!)
      }
    }
  })

  it('paints the tiles in that order', () => {
    const v = viewOf([2, 1, 2], [[1, 0, 1, 1], [0, 0, 0, 2], [1, 0, 0, 3], [0, 0, 1, 4]])
    const pics = new Map<number, object>([[1, { id: 1 }], [2, { id: 2 }], [3, { id: 3 }], [4, { id: 4 }]])
    const tiles: TileImages = { get: (id) => pics.get(id) as CanvasImageSource }
    const { ctx, calls } = fakeCtx()
    drawIso(ctx, v, { x: 0, y: 0, size: 200, tiles })
    const seen = calls.filter((c) => c.fn === 'drawImage').map((c) => (c.args[0] as { id: number }).id)
    const firstOf = (id: number): number => seen.indexOf(id)
    // (0,0,1) is furthest back from the (+X, +Y, -Z) corner; (1,0,0) nearest.
    expect(firstOf(4)).toBe(0)
    expect(firstOf(3)).toBeGreaterThan(firstOf(1))
    expect(firstOf(3)).toBeGreaterThan(firstOf(2))
  })

  it('a cutaway leaves out the front quarter', () => {
    const v = solid([4, 2, 4])
    const cut = isoOrder(v, true)
    expect(cut).toHaveLength(32 - 8)
    for (const i of cut) { const [x, , z] = cellAt(v.size, i); expect(x >= 2 && z < 2).toBe(false) }
  })

  it('hidden blocks are smoke: no tile is drawn for them', () => {
    const v = viewOf([1, 1, 1], [[0, 0, 0, 0]])
    const { ctx, calls } = fakeCtx()
    drawIso(ctx, v, { x: 0, y: 0, size: 80, tiles: { get: () => ({}) as CanvasImageSource } })
    expect(calls.some((c) => c.fn === 'drawImage')).toBe(false)
    expect(calls.filter((c) => c.fn === 'createRadialGradient').length).toBeGreaterThan(0)
  })

  const tile = (id: number): CanvasImageSource => ({ id }) as unknown as CanvasImageSource
  const piece = { piece: true } as unknown as CanvasImageSource

  it('a crafted material is a solid cell in its own tint, outlined in its colour, with its piece laid exactly over the cell', () => {
    // A Coil (68) alone, large enough to show its piece.
    const v = viewOf([1, 1, 1], [[0, 0, 0, 68]])
    const { ctx, calls } = fakeCtx()
    const opts = { x: 0, y: 0, size: 200, tiles: { get: tile }, pieces: { get: () => piece } }
    drawIso(ctx, v, opts)
    const tint = materialTint(68)!
    // Three faces filled in the tint, each outlined in the material's colour; no tile.
    expect(calls.filter((c) => c.fn === 'fillRect' && c.state.fillStyle === tint.face)).toHaveLength(3)
    expect(calls.filter((c) => c.fn === 'strokeRect' && c.state.strokeStyle === tint.edge && c.state.globalAlpha === 0.8)).toHaveLength(3)
    const drawn = calls.filter((c) => c.fn === 'drawImage')
    expect(drawn.map((c) => c.args[0])).toEqual([piece])
    // After its faces, and on the sheet: the cell's corners lie where the drawing puts them.
    expect(calls.indexOf(drawn[0])).toBeGreaterThan(calls.map((c) => c.fn).lastIndexOf('strokeRect'))
    const L = isoLayout(v.size, opts), [, x, y, w, h] = drawn[0].args as [unknown, number, number, number, number]
    expect(w).toBeCloseTo(ISO_SHEET.w * L.u); expect(h).toBeCloseTo(ISO_SHEET.h * L.u)
    for (const [cx, cy, cz] of [[0, 0, 0], [1, 1, 1], [1, 0, 0], [0, 1, 1]]) {
      const on = isoSheetPoint(cx, cy, cz), at = isoPoint(L, cx, cy, cz)
      expect(x + on[0] * L.u).toBeCloseTo(at[0]); expect(y + on[1] * L.u).toBeCloseTo(at[1])
    }
  })

  it('the piece is drawn at every size, a list thumbnail too (owner, 2027-01-01: the new material pictures everywhere); none with no pieces, or before the picture has loaded', () => {
    const count = (v: FinderView, size: number, pieces: false | { get(): CanvasImageSource | null }): [number, number] => {
      const { ctx, calls } = fakeCtx()
      drawIso(ctx, v, { x: 0, y: 0, size, tiles: { get: tile }, pieces })
      expect(isoLayout(v.size, { x: 0, y: 0, size }).u < PIECE_MIN_UNIT).toBe(size < 100)
      return [calls.filter((c) => c.fn === 'drawImage').length, calls.filter((c) => c.fn === 'fillRect' && c.state.fillStyle === materialTint(64)!.face).length]
    }
    const wall = solid([8, 5, 1], 64)
    // 5 by 8 Hullplate: 8 tops, 40 fronts, 5 sides show.
    expect(count(wall, 400, { get: () => piece })).toEqual([40, 53])
    expect(count(wall, 60, { get: () => piece })).toEqual([40, 53])
    expect(count(wall, 400, false)).toEqual([0, 53])
    expect(count(wall, 400, { get: () => null })).toEqual([0, 53])
  })

  it('tinted cells hide the faces between them as rock does, and a cell with no face showing draws no piece', () => {
    const { ctx, calls } = fakeCtx()
    drawIso(ctx, solid([3, 3, 3], 64), { x: 0, y: 0, size: 400, tiles: { get: tile }, pieces: { get: () => piece } })
    // 27 cells, 9 faces a side showing; the 19 cells on those three sides have their piece, the 8 behind none.
    expect(calls.filter((c) => c.fn === 'strokeRect')).toHaveLength(27)
    expect(calls.filter((c) => c.fn === 'drawImage')).toHaveLength(19)
  })

  it('at 14 points a cell or more, a known cell no face of which shows is outlined in its own colour through what covers it; never below', () => {
    // A Glowcore (42) wrapped in Coils, as the Thruster's recipe.
    const wrapped = viewOf([3, 3, 3], [[1, 1, 1, 42], [0, 1, 1, 68], [2, 1, 1, 68], [1, 0, 1, 68], [1, 2, 1, 68], [1, 1, 0, 68], [1, 1, 2, 68]])
    const through = (v: FinderView, size: number, color: string): number => {
      const { ctx, calls } = fakeCtx()
      drawIso(ctx, v, { x: 0, y: 0, size, tiles: { get: tile }, pieces: false })
      return calls.filter((c) => c.fn === 'stroke' && c.state.strokeStyle === color && c.state.globalAlpha === 0.6).length
    }
    const core = blockKind(42)!.edge
    expect(isoLayout(wrapped.size, { x: 0, y: 0, size: 300 }).u).toBeGreaterThanOrEqual(PIECE_MIN_UNIT)
    expect(through(wrapped, 300, core)).toBe(1)
    expect(isoLayout(wrapped.size, { x: 0, y: 0, size: 60 }).u).toBeLessThan(PIECE_MIN_UNIT)
    expect(through(wrapped, 60, core)).toBe(0)
    // A cell that shows a face is not outlined again; a hidden (smoke) cell inside is never told.
    expect(through(wrapped, 300, materialTint(68)!.edge)).toBe(0)
    // The middle of a slab is told by its edge, which shows: no outline. Rock (1) under rock, 3 by 3 by 3.
    expect(through(solid([3, 3, 3], 1), 300, blockKind(1)!.edge)).toBe(0)
    const smokeInside = viewOf([3, 3, 3], [[1, 1, 1, 0], [0, 1, 1, 68], [2, 1, 1, 68], [1, 0, 1, 68], [1, 2, 1, 68], [1, 1, 0, 68], [1, 1, 2, 68]])
    expect(through(smokeInside, 300, core)).toBe(0)
  })

  it('a cell seen only through panes of crafted glass is outlined as a buried one is; one open face to the air and it is not', () => {
    const through = (v: FinderView, color: string): number => {
      const { ctx, calls } = fakeCtx()
      drawIso(ctx, v, { x: 0, y: 0, size: 300, tiles: { get: tile }, pieces: false })
      return calls.filter((c) => c.fn === 'stroke' && c.state.strokeStyle === color && c.state.globalAlpha === 0.6).length
    }
    const core = blockKind(42)!.edge, glass = materialTint(66)!.edge
    // A Glowcore wrapped in Darkglass (66) on all six sides.
    const wrap: Array<[number, number, number, number]> = [[0, 1, 1, 66], [2, 1, 1, 66], [1, 0, 1, 66], [1, 2, 1, 66], [1, 1, 0, 66], [1, 1, 2, 66]]
    expect(through(viewOf([3, 3, 3], [[1, 1, 1, 42], ...wrap]), core)).toBe(1)
    // The pane on the viewer's +X side taken away: the core shows a face to the air.
    expect(through(viewOf([3, 3, 3], [[1, 1, 1, 42], ...wrap.filter((c) => c[0] !== 2)]), core)).toBe(0)
    // Glass all through: the inner panes are told by the outer ones.
    expect(through(solid([3, 3, 3], 66), glass)).toBe(0)
  })

  it('rock keeps its tile, a hidden cell its smoke, and Darkglass stays clear: what is behind it keeps its faces', () => {
    const { ctx, calls } = fakeCtx()
    // Rock behind Darkglass (66) on both near sides, a hidden cell on top of the rock.
    drawIso(ctx, viewOf([2, 2, 2], [[0, 0, 1, 1], [1, 0, 1, 66], [0, 0, 0, 66], [0, 1, 1, 0]]), { x: 0, y: 0, size: 200, tiles: { get: tile }, pieces: false })
    expect(calls.filter((c) => c.fn === 'drawImage' && (c.args[0] as { id: unknown }).id === 1)).toHaveLength(2)
    expect(calls.filter((c) => c.fn === 'createRadialGradient').length).toBeGreaterThan(0)
    expect(calls.filter((c) => c.fn === 'fillRect' && c.state.fillStyle === materialTint(66)!.face && c.state.globalAlpha === 0.9)).toHaveLength(6)
  })

  it('a material shown by its icon (the Strut) stands it upright in the middle of its green box; the others lay their piece on the cell', () => {
    expect(materialTint(67)!.icon).toBe(true)
    const iconed = KINDS.filter((k) => materialTint(k.id)?.icon).map((k) => k.id)
    // And the Well Cores (lib/gravityWell/wellCore.ts): a heart and its points, too fine for a cell; the Wells too.
    expect(iconed).toEqual([67, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83])
    const piece = { get: (id: number) => ({ id: `piece-${id}` }) as unknown as CanvasImageSource }
    const { ctx, calls } = fakeCtx()
    // A Strut (67) on a Hullplate (64), as the Ammo Can's handle.
    const opts = { x: 0, y: 0, size: 300, tiles: { get: tile }, pieces: piece }
    drawIso(ctx, viewOf([1, 2, 1], [[0, 0, 0, 64], [0, 1, 0, 67]]), opts)
    const L = isoLayout([1, 2, 1], opts)
    const drawnAt = (id: number) => calls.find((c) => c.fn === 'drawImage' && (c.args[0] as { id: unknown }).id === `piece-${id}`)!.args.slice(1) as number[]
    // The box keeps its green faces.
    expect(calls.filter((c) => c.fn === 'fillRect' && c.state.fillStyle === materialTint(67)!.face)).toHaveLength(3)
    const [x, y, w, h] = drawnAt(67), mid = isoPoint(L, 0.5, 1.5, 0.5)
    expect(w).toBeCloseTo(ICON_SIDE * L.u)
    expect(h).toBeCloseTo(w)
    expect(x + w / 2).toBeCloseTo(mid[0])
    expect(y + h / 2).toBeCloseTo(mid[1])
    expect(drawnAt(64)[2]).toBeCloseTo(ISO_SHEET.w * L.u)
  })

  it('every crafted material has a tint and a piece picture, and nothing else has; the tints stand apart in grey', () => {
    for (const k of KINDS) { expect(!!materialTint(k.id), k.name).toBe(isMade(k.id)); expect(k.id in PIECE_ISO, k.name).toBe(isMade(k.id)) }
    // Dark faces, near the pieces' own metal; Hullplate and Thruster, alike in grey, differ by their outlines.
    for (const k of KINDS.filter((m) => isMade(m.id))) expect(greyOf(materialTint(k.id)!.face), k.name).toBeLessThan(0.5)
    expect(greyOf(materialTint(64)!.edge) - greyOf(materialTint(69)!.edge)).toBeGreaterThan(0.15)
    // The materials' eight, and the Well Cores' one violet (one kind in six sizes).
    expect(new Set(KINDS.filter((k) => isMade(k.id)).map((k) => materialTint(k.id)!.edge)).size).toBe(9)
  })

  it('keeps the same scale whether the layers are apart or together', () => {
    const a = isoLayout([3, 4, 3], { x: 0, y: 0, size: 300, exploded: 1 })
    const b = isoLayout([3, 4, 3], { x: 0, y: 0, size: 300, exploded: 0 })
    expect(a).toEqual(b)
  })
})

describe('views along an axis', () => {
  // A column of two at (0, *, 0) and one block at (1, 0, 1), in a 2 by 2 by 2 box.
  const v = viewOf([2, 2, 2], [[0, 0, 0, 1], [0, 1, 0, 2], [1, 0, 1, 3]])

  it('from above: the top block of each column, X across and +Z up (the sun at the top edge)', () => {
    const g = axisGrid(v, 'y')
    expect([g.cols, g.rows]).toEqual([2, 2])
    // Row 0 is +Z (z = 1), row 1 is z = 0.
    expect(g.cells[2]).toMatchObject({ index: cellIndex(v.size, 0, 1, 0), depth: 0 })
    expect(g.cells[1]).toMatchObject({ index: cellIndex(v.size, 1, 0, 1), depth: 1 })
    expect(g.cells[0]).toBeNull()
    expect(g.cells[3]).toBeNull()
  })

  it('facing the sun: X across, Y up, the first block met from z = 0', () => {
    const g = axisGrid(v, 'z')
    expect(g.cells[0]).toMatchObject({ index: cellIndex(v.size, 0, 1, 0), depth: 0 })
    expect(g.cells[1]).toBeNull()
    expect(g.cells[2]).toMatchObject({ index: cellIndex(v.size, 0, 0, 0), depth: 0 })
    expect(g.cells[3]).toMatchObject({ index: cellIndex(v.size, 1, 0, 1), depth: 1 })
  })

  it('from +X: +Z on the right, the nearest block along -X', () => {
    const g = axisGrid(v, 'x')
    // Column 1 is +Z (z = 1), bottom row is Y0.
    expect(g.cells[3]).toMatchObject({ index: cellIndex(v.size, 1, 0, 1), depth: 0 })
    expect(g.cells[2]).toMatchObject({ index: cellIndex(v.size, 0, 0, 0), depth: 1 })
    expect(g.cells[0]).toMatchObject({ index: cellIndex(v.size, 0, 1, 0), depth: 1 })
    expect(g.cells[1]).toBeNull()
  })
})

describe('hasInterior', () => {
  it('a small solid has no inside', () => {
    expect(hasInterior(solid([2, 2, 2]))).toBe(false)
  })

  it('a solid 3 by 3 by 3 has a buried centre, and under it the bottom layer\'s centre (it shows only from below)', () => {
    const v = solid([3, 3, 3])
    expect([...buriedCells(v)]).toEqual([cellIndex(v.size, 1, 0, 1), cellIndex(v.size, 1, 1, 1)])
    expect(hasInterior(v)).toBe(true)
  })

  it('a block that shows only from underneath is buried: no view looks up at a build', () => {
    // A 3 by 3 floor with one block standing on its centre: the floor's centre shows only from below.
    const v = solid([3, 2, 3], 1, (x, y, z) => y === 1 && !(x === 1 && z === 1))
    expect([...buriedCells(v)]).toEqual([cellIndex(v.size, 1, 0, 1)])
    expect(hasInterior(v)).toBe(true)
    // The same floor bare: its centre shows from above.
    expect(hasInterior(solid([3, 1, 3]))).toBe(false)
  })

  it('the Aurora has an inside: the Glowcore at the centre of its bottom layer, and the cutaway opens a side of it', () => {
    const v = fullView(AURORA_RECIPE)
    const core = cellIndex(v.size, 1, 0, 1)
    expect(v.size).toEqual([3, 3, 3])
    expect(v.revealed.get(core)).toBe(GLOWCORE)
    expect([...buriedCells(v)]).toEqual([core])
    expect(hasInterior(v)).toBe(true)
    // The front quarter cut away takes the block on its +X side, and leaves the Glowcore and the Auroric over it.
    const cut = isoOrder(v, true)
    expect(cut).toContain(core)
    expect(cut).toContain(cellIndex(v.size, 1, 1, 1))
    expect(cut).not.toContain(cellIndex(v.size, 2, 0, 1))
  })

  it('a sealed box has a hollow', () => {
    const v = solid([3, 3, 3], 1, (x, y, z) => x === 1 && y === 1 && z === 1)
    expect([...enclosedEmpty(v)]).toEqual([cellIndex(v.size, 1, 1, 1)])
    expect(hasInterior(v)).toBe(true)
  })

  it('an open cup has none', () => {
    const v = solid([3, 2, 3], 1, (x, y, z) => x === 1 && y === 1 && z === 1)
    expect(enclosedEmpty(v).size).toBe(0)
    expect(hasInterior(v)).toBe(false)
  })
})

describe('showsCutaway', () => {
  it('every game blueprint shows its layers, a build with no inside among them (owner, 2026-12-19: "the missile battery blueprint is missing the layers cutaways")', () => {
    expect(GAME_GIFTS.length).toBeGreaterThanOrEqual(7)
    for (const gift of GAME_GIFTS) expect(showsCutaway(fullView(gift.recipe), true)).toBe(true)
    // The battery, the Compiler and the Missile have no inside: every block shows from outside. Still shown, as games.
    const battery = fullView(MISSILE_BATTERY_RECIPE)
    expect(hasInterior(battery)).toBe(false)
    expect(showsCutaway(battery, true)).toBe(true)
  })

  it('a player\'s build keeps the rule it had: the cutaway only when it has an inside', () => {
    expect(showsCutaway(solid([2, 4, 2]))).toBe(false)
    expect(showsCutaway(solid([2, 4, 2]), false)).toBe(false)
    expect(showsCutaway(solid([3, 3, 3]))).toBe(true)
  })

  it('the Missile Battery\'s sections are its recipe (DECK-0010 §8.13): four layers, each four of one block, Cinderrock to Prismite', () => {
    const v = fullView(MISSILE_BATTERY_RECIPE)
    expect(v.size).toEqual([2, 4, 2])
    // The spec's ids, written out here rather than taken from recipes.ts: Cinderrock 7, Basaltine 9, Frostshale 6, Prismite 8.
    const want = [7, 9, 6, 8]
    for (let y = 0; y < 4; y++) {
      const drawn: number[] = []
      const tiles: TileImages = { get: (id) => { drawn.push(id); return null } }
      const { ctx, calls } = fakeCtx()
      drawSection(ctx, v, y, { x: 0, y: 0, size: 40, tiles })
      expect(drawn).toEqual([want[y], want[y], want[y], want[y]])
      // Four filled squares, no smoke and no hollow mark: every cell of the layer is a block.
      expect(calls.filter((c) => c.fn === 'strokeRect' && c.state.strokeStyle === 'rgba(234, 246, 255, 0.5)')).toHaveLength(4)
      expect(calls.some((c) => c.fn === 'setLineDash')).toBe(false)
    }
  })
})

describe('isoHit', () => {
  it('names the block under the point, or none', () => {
    const v = solid([1, 1, 1])
    const opts = { x: 0, y: 0, size: 100 }
    const L = isoLayout(v.size, opts)
    const c = isoPoint(L, 0.5, 0.5, 0.5)
    expect(isoHit(v, opts, c[0], c[1])).toBe(0)
    expect(isoHit(v, opts, 1, 1)).toBeNull()
  })

  it('the front-most block wins where two overlap', () => {
    const v = solid([2, 1, 1])
    const opts = { x: 0, y: 0, size: 100 }
    const L = isoLayout(v.size, opts)
    const shared = isoPoint(L, 1, 0.5, 0.5)
    expect(isoHit(v, opts, shared[0], shared[1])).toBe(cellIndex(v.size, 1, 0, 0))
    const back = isoPoint(L, 0, 0.5, 0.8)
    expect(isoHit(v, opts, back[0], back[1])).toBe(cellIndex(v.size, 0, 0, 0))
  })

  it('a stacked build: the top block from above, the lower one at its foot', () => {
    const v = solid([1, 2, 1])
    const opts = { x: 0, y: 0, size: 100 }
    const L = isoLayout(v.size, opts)
    const top = isoPoint(L, 0.5, 2, 0.5)
    expect(isoHit(v, opts, top[0], top[1])).toBe(cellIndex(v.size, 0, 1, 0))
    const foot = isoPoint(L, 1, 0.2, 0.9)
    expect(isoHit(v, opts, foot[0], foot[1])).toBe(cellIndex(v.size, 0, 0, 0))
  })
})

describe('drawCompass', () => {
  it('from the sun, the black sun rings the centre', () => {
    const { ctx, calls } = fakeCtx()
    drawCompass(ctx, 50, 50, 40, 'z')
    const ring = calls.find((c) => c.fn === 'stroke' && c.state.strokeStyle === SUN_CORE)
    expect(ring).toBeTruthy()
    const arcs = calls.filter((c) => c.fn === 'arc' && c.args[0] === 50 && c.args[1] === 50)
    expect(arcs.length).toBeGreaterThan(1)
  })

  it('isometric: three arrows, the sun past +Z', () => {
    const { ctx, calls } = fakeCtx()
    drawCompass(ctx, 50, 50, 40, 'iso')
    expect(calls.filter((c) => c.fn === 'lineTo' && c.args[0] !== undefined).length).toBeGreaterThanOrEqual(3)
    // The sun sits up and to the right of centre (+Z in the isometric view, seen from the (+X, +Y, -Z) corner).
    const sun = calls.find((c) => c.fn === 'arc' && (c.args[0] as number) > 50 && (c.args[1] as number) < 50)
    expect(sun).toBeTruthy()
  })
})

describe('the black sun beside the isometric drawing', () => {
  // The box's outline on screen and a point's distance to it (outside), from the drawing's own projection.
  const outline = (L: ReturnType<typeof isoLayout>, s: readonly [number, number, number]): Array<[number, number]> => {
    const pts: Array<[number, number]> = []
    for (const X of [0, s[0]]) for (const Y of [0, s[1]]) for (const Z of [0, s[2]]) pts.push(isoPoint(L, X, Y, Z))
    return pts
  }
  const segDist = (p: [number, number], a: [number, number], b: [number, number]): number => {
    const ex = b[0] - a[0], ey = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1)))
    return Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t)
  }
  // Distance to the nearest edge between any two corners: never more than the true distance to the outline.
  const nearest = (p: [number, number], pts: Array<[number, number]>): number => {
    let best = Infinity
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) best = Math.min(best, segDist(p, pts[i], pts[j]))
    return best
  }

  for (const s of [[1, 1, 1], [3, 2, 3], [16, 16, 16], [16, 1, 1], [1, 16, 1], [1, 1, 16]] as const) {
    it(`a ${s.join(' by ')} box: the line reaches well past the box, the sun's glow stays clear of it, and everything fits`, () => {
      const L = isoLayout(s, { x: 0, y: 0, size: 320, floor: true, compass: 24 })
      expect(L.sun).toBeTruthy()
      const sun = L.sun!
      const at = (q: readonly number[]): [number, number] => [L.ox + q[0] * L.u, L.oy + q[1] * L.u]
      const pts = outline(L, s)
      const S = at(sun.s), B = at(sun.b), r = sun.r * L.u
      // The glow (about 1.9 radii) at least 16 px from the box.
      expect(nearest(S, pts) - r * 1.9).toBeGreaterThanOrEqual(15.5)
      // The line's end at least 48 px past the box along +Z (at the outline's 60 degree crossing, 48 x sin 60 straight out).
      expect(nearest(B, pts)).toBeGreaterThanOrEqual(48 * Math.sin(Math.PI / 3) - 1)
      // The sun and its glow inside the panel; the "+Z" label too.
      expect(S[0] + r * 1.9).toBeLessThanOrEqual(320)
      expect(S[1] - r * 1.9).toBeGreaterThanOrEqual(0)
      expect(S[0] + r * 1.8 + sun.font * L.u * 1.4).toBeLessThanOrEqual(320.5)
      // The sun runs up and to the right of the build's +Z face.
      const A = at(sun.a)
      expect(S[0]).toBeGreaterThan(A[0]); expect(S[1]).toBeLessThan(A[1])
      // The compass corner, top left, is clear of the box.
      const pad = 320 * 0.05
      expect(nearest([pad + 24, pad + 24], pts)).toBeGreaterThanOrEqual(24)
    })
  }

  it('the sun is the same size, against the drawing, for a tiny build and a big one', () => {
    const r = (s: readonly [number, number, number]): number => { const L = isoLayout(s, { x: 0, y: 0, size: 320, floor: true }); return L.sun!.r * L.u }
    expect(Math.abs(r([1, 1, 1]) - r([16, 16, 16]))).toBeLessThan(3)
  })
})

describe('isoCanvas: the room an isometric drawing needs', () => {
  it('keeps the build at the promised scale, inside the canvas and clear of the compass, for flat, long, tall and full shapes', () => {
    const room = { w: 320, h: 400, maxU: 40 }, compass = 24
    for (const size of [[1, 1, 1], [3, 3, 1], [9, 6, 14], [16, 1, 16], [16, 1, 1], [1, 1, 16], [1, 16, 1], [16, 16, 16]] as Array<[number, number, number]>) {
      const { w, h } = isoCanvas(size, room, { exploded: 0, floor: true, compass })
      const L = isoLayout(size, { x: 0, y: 0, size: w, height: h, exploded: 0, floor: true, compass })
      const [sx, sy, sz] = size
      const top = sy + (sy - 1) * L.gap
      const pts = [0, sx].flatMap((X) => [0, top].flatMap((Y) => [0, sz].map((Z) => isoPoint(L, X, Y, Z))))
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
      const bw = (Math.max(...xs) - Math.min(...xs)) / L.u, bh = (Math.max(...ys) - Math.min(...ys)) / L.u
      const promised = Math.min(room.maxU, room.w / bw, room.h / bh)
      expect(L.u).toBeGreaterThanOrEqual(promised * 0.98)
      expect(Math.min(...xs, ...ys)).toBeGreaterThanOrEqual(0)
      expect(Math.max(...xs)).toBeLessThanOrEqual(w)
      expect(Math.max(...ys)).toBeLessThanOrEqual(h)
      const at = isoPad(w, h) + compass
      for (const [x, y] of pts) expect(Math.hypot(x - at, y - at)).toBeGreaterThanOrEqual(compass)
    }
  })
})
