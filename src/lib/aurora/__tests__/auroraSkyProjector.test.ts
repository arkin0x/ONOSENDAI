/**
 * auroraSkyProjector.test.ts - the Aurora's Sky Projector (owner, 2026-12-18: "the Aurora needs to have a techie
 * vibe"; his pick of three machines): the model reads with its lights carried inside it (no fetch); the Aurora's
 * card draws its iso, z, y and x pictures; a card saved before, drawn with the crystal, is made again once with the
 * projector's; the prize toy stands as it; and the machine's box, which stands it in its gibson, is the model's own.
 */

import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

const h = vi.hoisted(() => ({ drawn: [] as Array<{ name: string; views: readonly string[] }> }))
// The pictures need a canvas: record what is asked for, and give a picture for each view.
vi.mock('../../blueprint/prizeViews', () => ({
  prizeImagesWhole: async (m: { name?: string }, _how: string, views: readonly string[]) => {
    h.drawn.push({ name: m.name ?? '', views })
    return Object.fromEntries(views.map((v) => [v, uriOf(png(256, 256, chunk('tEXt', [...v].map((c) => c.charCodeAt(0)))))]))
  },
  geometryImages: (_g: unknown, _how: string, views: readonly string[]) => Object.fromEntries(views.map((v) => [v, uriOf(png(256, 256, chunk('tEXt', [...v].map((c) => c.charCodeAt(0)))))])),
}))

import auroraJson from '../auroraSkyProjector.sno.json'
import { AURORA_AUTHOR, AURORA_BOX, auroraModel, auroraModelNow } from '../auroraModel'
import { DRIFTSILT } from '../auroraRecipe'
import { toyGeometryFor, toyModelFor } from '../../blueprint/toyModel'
import { podModel } from '../../blueprint/podModel'
import { compilerModel } from '../../blueprint/compilerModel'
import { AURORA_GIFT, COMPILER_GIFT, GAME_GIFTS, MISSILE_GIFT, POD_GIFT, QUARRY_GIFT, giftRecord, grantGiftIfDue, redrawIfStale, staleLook } from '../../blueprint/gameBlueprint'
import { AURORA_CARD_ID } from '../../blueprint/gameCard'
import { readRecord } from '../../blueprint/format'
import { useBlueprints } from '../../../store/useBlueprints'
import { useCyberspace } from '../../../store/useCyberspace'
import { PIC, chunk, png, uriOf } from '../../../test/pictures'

describe('the Sky Projector model', () => {
  it('reads once, its lights carried inside it under the zero key (no fetch)', async () => {
    const m = await auroraModel()
    expect(m).not.toBeNull()
    expect(m!.name).toBe('The Aurora')
    expect(m!.mode).toBe('solid')
    expect(m!.faces.length).toBeGreaterThan(0)
    expect(m!.faces.flat().every((i) => i >= 0 && i < m!.vertices.length)).toBe(true)
    expect(m!.parts?.length).toBeGreaterThan(0)
    expect(AURORA_AUTHOR).toBe('0'.repeat(64))
    const refs = (auroraJson as { refs: string[][] }).refs
    for (const r of refs) expect(r[1].startsWith(`33331:${AURORA_AUTHOR}:aurora-sky-projector/`)).toBe(true)
    // Every light it places is in its own table: nothing to fetch.
    const table = (auroraJson as { objects: Record<string, unknown> }).objects
    for (const r of refs) expect(table[r[1]]).toBeDefined()
    expect(await auroraModel()).toBe(m)
    expect(auroraModelNow()).toBe(m)
  })

  it('its ribbons are light only (points and lines), in the aurora\'s colours; the machine itself is the solid', () => {
    const table = (auroraJson as { objects: Record<string, { mode: string; vertices: unknown[] }> }).objects
    const modes = Object.values(table).map((o) => o.mode)
    expect(new Set(modes)).toEqual(new Set(['points', 'lines']))
    const ribbon = Object.entries(table).find(([k]) => k.endsWith('/parts/ribbon'))
    expect(ribbon?.[1].vertices.length).toBeGreaterThan(100)
    // Under the 500 points drawn for one object.
    const points = Object.values(table).filter((o) => o.mode === 'points').reduce((n, o) => n + o.vertices.length, 0)
    expect(points).toBeLessThan(500)
  })

  it('AURORA_BOX is the machine\'s own box (it stands the machine on its gibson\'s floor)', async () => {
    const m = (await auroraModel())!
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
    for (const v of m.vertices) for (let k = 0; k < 3; k++) {
      const x = v.p[k]! + (v.t?.[k] ?? 0) / 120
      lo[k] = Math.min(lo[k]!, x); hi[k] = Math.max(hi[k]!, x)
    }
    for (let k = 0; k < 3; k++) {
      expect(AURORA_BOX.min[k]).toBeCloseTo(lo[k]!, 1)
      expect(AURORA_BOX.max[k]).toBeCloseTo(hi[k]!, 1)
    }
  })
})

describe('the Aurora\'s blueprint card', () => {
  it('draws the Sky Projector\'s iso, z, y and x pictures, as the pod\'s draws the Hex Hive\'s', async () => {
    h.drawn.length = 0
    const views = await AURORA_GIFT.draw()
    expect(Object.keys(views).sort()).toEqual(['iso', 'x', 'y', 'z'])
    // Its name is what a screen reader hears as its picture turns (scene/ShardSpin.tsx: "The Aurora, turning").
    expect(h.drawn).toEqual([{ name: 'The Aurora', views: ['iso', 'z', 'y', 'x'] }])
    const rec = await giftRecord(AURORA_GIFT, views)
    expect(readRecord(rec)!.sheet.prize).toMatchObject({ reveal: 'render', name: AURORA_GIFT.title })
    expect(staleLook(AURORA_GIFT, rec)).toBe(false)
  })

  it('a card saved with the crystal is made again once, with the projector\'s pictures', async () => {
    const pk = 'ab'.repeat(32)
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } })
    await useBlueprints.getState().load(pk)
    // A card as #1324 granted it: the crystal's pictures, dated 1_795_000_000.
    const crystal = { iso: PIC }
    const old = { ...(await giftRecord({ ...AURORA_GIFT, lookAt: undefined }, crystal)), created_at: 1_795_000_000 }
    expect(staleLook(AURORA_GIFT, old)).toBe(true)
    useBlueprints.getState().addGame({ lookup: AURORA_GIFT.lookup, record: old as never })
    const rowKey = `${pk}/${AURORA_CARD_ID}`
    const card = () => useBlueprints.getState().cards.find((c) => c.rowKey === rowKey)!

    // No canvas: the card keeps the pictures it has and is tried again later.
    expect(await redrawIfStale(AURORA_GIFT, pk, async () => ({}))).toBe(false)
    expect(card().record).toEqual(old)

    const redraw = vi.fn(AURORA_GIFT.draw)
    expect(await grantGiftIfDue(AURORA_GIFT, pk, { [DRIFTSILT]: 1 }, redraw)).toBe(false)
    await vi.waitFor(() => expect(staleLook(AURORA_GIFT, card().record)).toBe(false))
    expect(redraw).toHaveBeenCalledTimes(1)
    expect(readRecord(card().record)!.views.iso).not.toBe(crystal.iso)
    expect(Object.keys(readRecord(card().record)!.views).sort()).toEqual(['iso', 'x', 'y', 'z'])

    // Once: never again, and never a second card.
    const again = vi.fn(AURORA_GIFT.draw)
    expect(await redrawIfStale(AURORA_GIFT, pk, again)).toBe(false)
    expect(await grantGiftIfDue(AURORA_GIFT, pk, { [DRIFTSILT]: 1 }, again)).toBe(false)
    expect(again).not.toHaveBeenCalled()
    expect(useBlueprints.getState().cards.filter((c) => c.rowKey === rowKey)).toHaveLength(1)
  })

  it('only the Aurora\'s look moved: every other gift keeps the look it had', () => {
    expect(AURORA_GIFT.lookAt).toBe(1_795_000_005)
    expect(GAME_GIFTS.filter((g) => g.lookAt === AURORA_GIFT.lookAt)).toEqual([AURORA_GIFT])
    expect(POD_GIFT.lookAt).toBe(1_795_000_003)
    expect(MISSILE_GIFT.lookAt).toBe(1_795_000_004)
    expect(QUARRY_GIFT.lookAt).toBe(1_795_000_001)
    expect(COMPILER_GIFT.lookAt).toBeUndefined()
  })
})

describe('the Aurora\'s prize toy', () => {
  it('stands as the Sky Projector; the others as before', () => {
    expect(toyModelFor({ type: 'tool', tool: 'aurora' })).toBe(auroraModel)
    expect(toyGeometryFor({ type: 'tool', tool: 'aurora' })).toBeNull()
    expect(toyModelFor({ type: 'tool', tool: 'swarm-pod' })).toBe(podModel)
    expect(toyModelFor({ type: 'tool', tool: 'compiler' })).toBe(compilerModel)
  })
})
