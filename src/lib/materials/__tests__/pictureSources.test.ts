/**
 * pictureSources.test.ts - every place a blueprint, or a block taken, shows a crafted material, and where its picture
 * comes from (owner, 2027-01-01: "make sure the new material icons are used on the outside pic and the inside of the
 * blueprint too - everywhere"; "the block that pops out is the small version of the material block model"):
 *
 * - the card's thumbnail in BAG > BLUEPRINTS, the grid's tile, a hotbar slot's picture and EXAMINE's isometric drawing
 *   (draw.ts drawIso): the piece, PIECE_ISO (or PIECE_PICTURES for a piece drawn upright), at every size;
 * - EXAMINE's parts list, its views along the axes, its layers and cuts (draw.ts drawAxisView, drawSection,
 *   drawUpright) and every swatch (terrain/Swatch.tsx, BlueprintTool's): tileUrl, which is PIECE_PICTURES;
 * - EXAMINE's prize pictures and the card's prize corner: the card's record, drawn from PIECE_PRIZE, and drawn again for
 *   a card held from before (MATERIAL_LOOK);
 * - the Beacon Flare's and the Gravity Well's "any block" cell, where it lands on a material: as that material's cell;
 * - a drop (a Hammer's or the Compiler's take, a smash's return, a Quarry Charge's blast, a missile's): dropPiece, the
 *   piece it places made small, in the field's own metal, glass and glow (terrain/craftMaterial.ts dropCraft).
 * The three made-by-script tables are one look (scripts/material-pictures.mjs), and no surface reads the old flat tile.
 */

import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { KINDS, blockKind } from '../../terrain/blocks'
import { tileUrl } from '../../terrain/tiles'
import { crafted } from '../craft/cells'
import { PIECE_ISO, ISO_LOOK } from '../pieceIso.gen'
import { PIECE_PICTURES, PICTURES_LOOK } from '../piecePictures.gen'
import { PIECE_PRIZE, PRIZE_LOOK } from '../piecePrize.gen'
import { MATERIAL_GIFTS, MATERIAL_LOOK, WELL_CORE_GIFTS, WELL_GIFT } from '../materialGifts'
import { materialTint } from '../materialTints'
import { staleLook } from '../../blueprint/gameBlueprint'
import { ANY_CYCLE_MS, WELL_CORE_IDS, WELL_CORE_TILES, drawIso } from '../../blueprint/draw'
import type { FinderView } from '../../blueprint/format'
import { THUMB_PX } from '../../../hud/ui/Chamfer'
import { DropField, dropPiece } from '../../../scene/quarryDrops'
import { onePiece } from '../craft/one'
import type { InstancedBufferGeometry, ShaderMaterial } from 'three'
import { makeDrop } from '../../terrain/quarry'

const MADE = KINDS.filter((k) => crafted(k.id) && PIECE_PICTURES[k.id]).map((k) => k.id)
const ROOT = join(__dirname, '../../../..')

describe('the made-by-script tables', () => {
  it('are one look, all three stamped alike, and the look the blueprint cards are drawn with', () => {
    const look = createHash('sha256').update(JSON.stringify([PIECE_ISO, PIECE_PICTURES, PIECE_PRIZE])).digest('hex').slice(0, 16)
    expect(ISO_LOOK).toBe(look)
    expect(PICTURES_LOOK).toBe(look)
    expect(PRIZE_LOOK, 'piecePrize.gen.ts is from another run: make all three with scripts/material-pictures.mjs --write').toBe(look)
    expect(MATERIAL_LOOK.pictures, 'new pictures: set MATERIAL_LOOK to their look and a later date, so held cards are drawn again').toBe(look)
  })

  it('hold every crafted material, in all three', () => {
    expect(MADE.length).toBeGreaterThanOrEqual(8)
    for (const id of MADE) {
      expect(PIECE_ISO[id], String(id)).toBeTruthy()
      expect(Object.keys(PIECE_PRIZE[id] ?? {}).sort(), String(id)).toEqual(['iso', 'x', 'y', 'z'])
    }
  })
})

describe('the material blueprint cards', () => {
  const gifts = [...MATERIAL_GIFTS, ...WELL_CORE_GIFTS, WELL_GIFT]

  it('are drawn with the look of now, and one held from before it is drawn again', () => {
    for (const g of gifts) {
      expect(g.lookAt, g.cardId).toBe(MATERIAL_LOOK.at)
      // A card granted before 2.73.0's blocks, at the look of 2026-12-22.
      expect(staleLook(g, { created_at: 1_797_900_002 }), g.cardId).toBe(true)
      expect(staleLook(g, { created_at: MATERIAL_LOOK.at }), g.cardId).toBe(false)
    }
  })

  it("draw their prize pictures from PIECE_PRIZE, the block's", async () => {
    for (const g of gifts) {
      const views = await g.draw()
      const id = g.prize.type === 'block' ? g.prize.block : -1
      expect(views, g.cardId).toEqual(PIECE_PRIZE[id])
    }
  })
})

describe('every blueprint surface', () => {
  it("tileUrl, for EXAMINE's parts list, views, layers and cuts, and every swatch, is the material's picture on every face", () => {
    for (const id of MADE) for (const face of [0, 1, 2]) expect(tileUrl(blockKind(id)!, face), `${id}:${face}`).toBe(PIECE_PICTURES[id])
  })

  // Pictures load at once here, so the drawing can be asked what it laid over each cell.
  const RealImage = globalThis.Image
  beforeAll(() => {
    class Loaded { src = ''; complete = true; naturalWidth = 224; naturalHeight = 250; onload: (() => void) | null = null }
    ;(globalThis as { Image: unknown }).Image = Loaded
  })
  afterAll(() => { (globalThis as { Image: unknown }).Image = RealImage })

  const drawn = (view: FinderView, size: number, tiles?: Parameters<typeof drawIso>[2]['tiles']): string[] => {
    const out: string[] = []
    const ctx = new Proxy({}, {
      get: (_t, k) => (k === 'drawImage' ? (img: { src?: string; width?: number }) => { out.push(img.src ?? `canvas:${img.width}`) } : k === 'getTransform' ? () => ({ a: 1 }) : () => undefined),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D
    drawIso(ctx, view, { x: 0, y: 0, size, ...(tiles ? { tiles } : {}) })
    return out
  }
  const one = (id: number): FinderView => ({ size: [1, 1, 1], occupied: [true], revealed: new Map([[0, id]]) }) as unknown as FinderView

  it("the isometric drawing lays the material's own piece over its cell, at EXAMINE's size and at a list thumbnail's", () => {
    for (const id of MADE) {
      const want = materialTint(id)?.icon ? PIECE_PICTURES[id] : PIECE_ISO[id]
      expect(drawn(one(id), 400), String(id)).toEqual([want])
      // A thumbnail draws from a small copy of the same picture (draw.ts smallPiece), never the tint alone.
      const small = drawn({ size: [16, 16, 16], occupied: Array(4096).fill(false).map((_, i) => i === 0), revealed: new Map([[0, id]]) } as unknown as FinderView, THUMB_PX)
      expect(small.length, String(id)).toBe(1)
    }
  })

  it('the Gravity Well guide\'s "any Well Core" cell is drawn as the Well Core it shows now', () => {
    const spy = vi.spyOn(Date, 'now')
    try {
      for (const [i, core] of WELL_CORE_IDS.entries()) {
        spy.mockReturnValue(i * ANY_CYCLE_MS + 1)
        expect(WELL_CORE_TILES.shown!(255)).toBe(core)
        expect(drawn(one(255), 400, WELL_CORE_TILES), String(core)).toEqual([PIECE_PICTURES[core]])
      }
    } finally { spy.mockRestore() }
  })

  it('no blueprint surface reads the old flat tile or leaves the pieces out', () => {
    const files = [
      ...readdirSync(join(ROOT, 'src/hud/blueprint')).filter((f) => /\.tsx?$/.test(f)).map((f) => `src/hud/blueprint/${f}`),
      'src/lib/blueprint/draw.ts', 'src/terrain/Swatch.tsx', 'src/terrain/PrizeIcon.tsx', 'src/terrain/ItemFace.tsx', 'src/hud/ItemRows.tsx', 'src/scene/quarryDrops.ts',
    ]
    for (const f of files) {
      const text = readFileSync(join(ROOT, f), 'utf8')
      expect(text, f).not.toMatch(/\b(materialTile|makeIconTile)\b/)
      expect(text, f).not.toMatch(/pieces:\s*false/)
    }
  })
})

describe('a block taken, floating and flying to you', () => {
  it("a crafted material's drop is the piece it places, in the field's own metal, glass and glow; any other block's is its tiled cube", () => {
    for (const id of MADE) {
      const g = dropPiece(id), p = onePiece(id)!
      expect(g, String(id)).not.toBeNull()
      // The very piece the world places: its metal's and its glass's facets, every one.
      expect(g!.solid.getIndex()!.count, String(id)).toBe(p.solid.indices.length)
      expect(g!.glass?.getIndex()!.count ?? 0, String(id)).toBe(p.glass.indices.length)
      // Read as the craft materials read it: the metal's and glass's own attributes, no flat colours.
      for (const a of ['aCol', 'aFx', 'aL1', 'aC1']) expect(g!.solid.getAttribute(a), `${id} ${a}`).toBeTruthy()
      expect(g!.solid.getAttribute('color'), String(id)).toBeUndefined()
    }
    expect(dropPiece(1)).toBeNull()
    const f = new DropField()
    const field = { world: { origin: { x: 1000n, y: 2000n, z: 3000n } }, plane: 0 }
    f.update(field, [makeDrop(1000n, 2000n, 3000n, 0, 64, Date.now()), makeDrop(1001n, 2000n, 3000n, 0, 66, Date.now()), makeDrop(1002n, 2000n, 3000n, 0, 1, Date.now()), makeDrop(1003n, 2000n, 3000n, 0, 65, Date.now())], 1)
    const hull = f.kinds.get(64)!, dark = f.kinds.get(66)!, rock = f.kinds.get(1)!
    // Hullplate in the field's metal (the craft look's fragment, moved as a drop); Darkglass's glass over it, on the same instances.
    expect(hull.piece[0].geometry.getIndex()!.count).toBe(onePiece(64)!.solid.indices.length)
    const metal = hull.piece[0].material as ShaderMaterial
    expect(metal.defines.DROP).toBe('')
    expect(metal.vertexShader).toContain('dropPose()')
    expect(metal.fragmentShader).toContain('col *= vDropLight')
    expect(metal.uniforms.uTime).toBe(f.time)
    // Within what every GPU takes (16 attributes, counted as declared): three's own three, the piece's, the drop's and its
    // place (aPlace), on a plain mesh so no instance matrix (four more) is declared.
    const slots = [...metal.vertexShader.matchAll(/attribute\s+\w+\s+(\w+)/g)].map((m) => m[1]).concat(['position', 'normal', 'uv'])
    expect(slots).toContain('aPlace')
    expect(slots.length).toBeLessThanOrEqual(14)
    for (const m of hull.piece) expect((m as { isInstancedMesh?: boolean }).isInstancedMesh).toBeFalsy()
    const glass = dark.piece.find((m) => (m.material as ShaderMaterial).defines?.GLASSY === '')!
    expect(glass).toBeTruthy()
    for (const m of dark.piece) expect(m.geometry.getAttribute('aDrop')).toBe(dark.drop)
    // Drawn as many as its kind holds (the holder itself draws nothing).
    dark.mesh.count = 1
    glass.onBeforeRender(null as never, null as never, null as never, null as never, null as never, null as never)
    expect((glass.geometry as InstancedBufferGeometry).instanceCount).toBe(1)
    expect((dark.mesh.material as { visible: boolean }).visible).toBe(false)
    // Every crafted kind shares the one pair; a rock keeps its tiled cube and its own shader.
    for (const m of dark.piece) expect([metal, glass.material]).toContain(m.material)
    expect(f.kinds.get(65)!.piece[0].material).toBe(metal)
    expect(rock.piece).toEqual([])
    expect(rock.mesh.geometry.getAttribute('position').count).toBe(24)
    expect((rock.mesh.material as ShaderMaterial).vertexShader).toContain('dropPose()')
    expect((rock.mesh.material as ShaderMaterial).defines?.DROP).toBeUndefined()
    f.dispose()
  })
})
