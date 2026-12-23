/**
 * podHexHive.test.ts - the Swarm Pod's Hex Hive (owner, 2026-12-17: "Hex
 * hive is my pick") and the Missile card's dart (owner, 2026-12-17: "i'd like
 * the missile's model to be shown as the prize (but x50)"): the pod model
 * reads with its parts carried inside it (no fetch); both cards draw their
 * iso, z, y and x pictures, the missile's from the swarm's own dart; a card
 * saved before, described with no pictures, is made again once with them;
 * and the pod's prize toy stands as the Hex Hive, the missiles' as the dart (owner, 2026-12-17: "the missile model
 * does not show up in the prize bubble").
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
vi.mock('../prizeViews', () => ({
  prizeImagesWhole: async (m: { name?: string }, _how: string, views: readonly string[]) => {
    h.drawn.push({ name: m.name ?? '', views })
    return Object.fromEntries(views.map((v) => [v, uriOf(png(256, 256, chunk('tEXt', [...v].map((c) => c.charCodeAt(0)))))]))
  },
  geometryImages: (g: { positions: ArrayLike<number> }, _how: string, views: readonly string[]) => {
    h.drawn.push({ name: `geometry of ${g.positions.length / 3} corners`, views })
    return Object.fromEntries(views.map((v) => [v, uriOf(png(256, 256, chunk('tEXt', [...v].map((c) => c.charCodeAt(0)))))]))
  },
}))

import podJson from '../swarmPodHexHive.sno.json'
import { POD_AUTHOR, podModel } from '../podModel'
import { toyGeometryFor, toyModelFor } from '../toyModel'
import { compilerModel } from '../compilerModel'
import { quarryModel } from '../quarryModel'
import { COMPILER_GIFT, FLARE_GIFT, GAME_GIFTS, MISSILE_GIFT, POD_GIFT, QUARRY_GIFT, giftRecord, grantGiftIfDue, redrawIfStale, staleLook } from '../gameBlueprint'
import { MISSILE_CARD_ID, POD_CARD_ID, gamePrizeName } from '../gameCard'
import { missileGeometry } from '../../swarm/missileModel'
import { DART_BODY, DART_FIN, DART_TIP, dartTriangles } from '../../swarm/dartShape'
import { MISSILE_COUNT } from '../../swarm/swarmRules'
import { prizeShort } from '../../../hud/blueprint/ExamineSheet'
import { readRecord } from '../format'
import { useBlueprints } from '../../../store/useBlueprints'
import { useCyberspace } from '../../../store/useCyberspace'
import { PIC, chunk, png, uriOf } from '../../../test/pictures'
import { CHRONITE } from '../recipes'

describe('the Hex Hive model', () => {
  it('reads once, its parts carried inside it under the zero key (no fetch)', async () => {
    const m = await podModel()
    expect(m).not.toBeNull()
    expect(m!.parts?.length).toBeGreaterThan(0)
    expect(POD_AUTHOR).toBe('0'.repeat(64))
    const refs = (podJson as { refs: string[][] }).refs
    for (const r of refs) expect(r[1].startsWith(`33331:${POD_AUTHOR}:swarm-pod-hex-hive/`)).toBe(true)
    expect(await podModel()).toBe(m)
  })
})

describe('the pod\'s blueprint card', () => {
  it('draws the Hex Hive\'s iso, z, y and x pictures, as the Compiler\'s does', async () => {
    h.drawn.length = 0
    const views = await POD_GIFT.draw()
    expect(Object.keys(views).sort()).toEqual(['iso', 'x', 'y', 'z'])
    expect(h.drawn).toEqual([{ name: 'Swarm Pod (Hex Hive)', views: ['iso', 'z', 'y', 'x'] }])
    const rec = await giftRecord(POD_GIFT, views)
    expect(readRecord(rec)!.sheet.prize).toMatchObject({ reveal: 'render', name: POD_GIFT.title })
    expect(Object.keys(readRecord(rec)!.views).sort()).toEqual(['iso', 'x', 'y', 'z'])
    expect(staleLook(POD_GIFT, rec)).toBe(false)
  })

  it('a pod card saved before the Hex Hive is made again once, with its pictures; no other card is', async () => {
    const pk = 'ef'.repeat(32)
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } })
    await useBlueprints.getState().load(pk)
    // A card as #1301 granted it: described, no pictures, dated 1_795_000_000.
    const old = { ...(await giftRecord({ ...POD_GIFT, lookAt: undefined }, {})), created_at: 1_795_000_000 }
    expect(readRecord(old)!.sheet.prize).toMatchObject({ reveal: 'description' })
    expect(staleLook(POD_GIFT, old)).toBe(true)
    useBlueprints.getState().addGame({ lookup: POD_GIFT.lookup, record: old as never })
    const rowKey = `${pk}/${POD_CARD_ID}`

    // No canvas (WebGL lost): the card keeps its description and is tried again later.
    expect(await redrawIfStale(POD_GIFT, pk, async () => ({}))).toBe(false)
    expect(useBlueprints.getState().cards.find((c) => c.rowKey === rowKey)!.record).toEqual(old)

    // The grant check finds it stale and makes it again, with the Hex Hive's pictures.
    const redraw = vi.fn(POD_GIFT.draw)
    expect(await grantGiftIfDue(POD_GIFT, pk, { [CHRONITE]: 1 }, redraw)).toBe(false)
    await vi.waitFor(() => expect(staleLook(POD_GIFT, useBlueprints.getState().cards.find((c) => c.rowKey === rowKey)!.record)).toBe(false))
    expect(redraw).toHaveBeenCalledTimes(1)
    const card = useBlueprints.getState().cards.find((c) => c.rowKey === rowKey)!
    expect(readRecord(card.record)!.sheet.prize).toMatchObject({ reveal: 'render' })
    expect(Object.keys(readRecord(card.record)!.views).sort()).toEqual(['iso', 'x', 'y', 'z'])

    // Once: never again, and never a second card.
    const again = vi.fn(POD_GIFT.draw)
    expect(await redrawIfStale(POD_GIFT, pk, again)).toBe(false)
    expect(await grantGiftIfDue(POD_GIFT, pk, { [CHRONITE]: 1 }, again)).toBe(false)
    expect(again).not.toHaveBeenCalled()
    expect(useBlueprints.getState().cards.filter((c) => c.rowKey === rowKey)).toHaveLength(1)
  })

  it('a card granted with no pictures (its model not read) is dated before its look, and drawn on the next check that can draw; every gift with a model (review of #1317)', async () => {
    const pic = PIC
    const four = async (): Promise<Record<string, string>> => ({ iso: pic, z: pic, y: pic, x: pic })
    for (const [i, gift] of [COMPILER_GIFT, QUARRY_GIFT, POD_GIFT, MISSILE_GIFT].entries()) {
      const counts = { [gift.types[0]!]: 1 }
      const pk = ['a1', 'b2', 'c3', 'd4'][i]!.repeat(32)
      useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } })
      await useBlueprints.getState().load(pk)
      const rowKey = `${pk}/${gift.cardId}`
      const card = () => useBlueprints.getState().cards.find((c) => c.rowKey === rowKey)!
      expect(await grantGiftIfDue(gift, pk, counts, async () => ({}))).toBe(true)
      expect(readRecord(card().record)!.sheet.prize).toMatchObject({ reveal: 'description' })
      expect(staleLook(gift, card().record)).toBe(true)
      // Still no canvas: kept as it is.
      expect(await redrawIfStale(gift, pk, async () => ({}))).toBe(false)
      // The next check that can draw: drawn, once.
      const draw = vi.fn(four)
      await grantGiftIfDue(gift, pk, counts, draw)
      await vi.waitFor(() => expect(staleLook(gift, card().record)).toBe(false))
      expect(readRecord(card().record)!.sheet.prize).toMatchObject({ reveal: 'render' })
      await grantGiftIfDue(gift, pk, counts, draw)
      expect(draw).toHaveBeenCalledTimes(1)
      expect(useBlueprints.getState().cards.filter((c) => c.rowKey === rowKey)).toHaveLength(1)
    }
    // A card drawn with pictures is never stale; the beacon flare's hidden prize never is.
    expect(staleLook(COMPILER_GIFT, await giftRecord(COMPILER_GIFT, { iso: pic }))).toBe(false)
    expect(staleLook(FLARE_GIFT, await giftRecord(FLARE_GIFT, {}))).toBe(false)
  })

  it('only the pod\'s and the missile\'s looks moved: every other gift keeps the look it had', () => {
    expect(POD_GIFT.lookAt).toBe(1_795_000_003)
    expect(MISSILE_GIFT.lookAt).toBe(1_795_000_004)
    expect(COMPILER_GIFT.lookAt).toBeUndefined()
    expect(QUARRY_GIFT.lookAt).toBe(1_795_000_001)
    expect(GAME_GIFTS.filter((g) => g.lookAt === POD_GIFT.lookAt)).toEqual([POD_GIFT])
    expect(GAME_GIFTS.filter((g) => g.lookAt === MISSILE_GIFT.lookAt)).toEqual([MISSILE_GIFT])
  })
})

describe('the Missile blueprint card', () => {
  it('draws the swarm\'s own dart, iso, z, y and x; its PRIZE counts MISSILE_COUNT', async () => {
    h.drawn.length = 0
    const views = await MISSILE_GIFT.draw()
    expect(Object.keys(views).sort()).toEqual(['iso', 'x', 'y', 'z'])
    expect(h.drawn).toEqual([{ name: `geometry of ${dartTriangles().part.length} corners`, views: ['iso', 'z', 'y', 'x'] }])
    const rec = await giftRecord(MISSILE_GIFT, views)
    expect(readRecord(rec)!.sheet.prize).toMatchObject({ reveal: 'render', name: 'Missiles' })
    expect(staleLook(MISSILE_GIFT, rec)).toBe(false)
    expect(prizeShort('render', true, gamePrizeName(MISSILE_CARD_ID))).toBe(`${MISSILE_COUNT} Missiles`)
  })

  it('the dart is the swarm\'s: its triangles, its white body, red fins and violet nose, stood nose up', () => {
    const g = missileGeometry()
    const d = dartTriangles()
    expect(g.positions.length).toBe(d.pos.length)
    expect(g.index).toHaveLength(d.part.length)
    const hex = (c: string): number[] => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255] }
    const colourAt = (i: number): number[] => [0, 1, 2].map((k) => Math.round(g.colors[i * 3 + k] * 255))
    const seen = new Set<string>()
    for (let i = 0; i < d.part.length; i++) {
      const want = d.part[i] > 0.75 ? DART_TIP : d.part[i] > 0.25 ? DART_FIN : DART_BODY
      expect(colourAt(i)).toEqual(hex(want))
      seen.add(want)
    }
    expect(seen).toEqual(new Set([DART_BODY, DART_FIN, DART_TIP]))
    // Nose up: the highest corner is the nose's point, on the axis.
    let top = 0
    for (let i = 1; i < d.part.length; i++) if (g.positions[i * 3 + 1] > g.positions[top * 3 + 1]) top = i
    expect(d.part[top]).toBe(1)
    expect(g.positions[top * 3 + 1]).toBeCloseTo(0.48)
    expect(Math.hypot(g.positions[top * 3], g.positions[top * 3 + 2])).toBeCloseTo(0)
  })
})

describe('the prize toy', () => {
  it('stands as the Hex Hive for a pod, the dart for the missiles, and as before for the rest', () => {
    expect(toyModelFor({ type: 'tool', tool: 'swarm-pod' })).toBe(podModel)
    expect(toyModelFor({ type: 'tool', tool: 'missile' })).toBeNull()
    expect(toyGeometryFor({ type: 'tool', tool: 'missile' })).toBe(missileGeometry)
    expect(toyGeometryFor({ type: 'tool', tool: 'swarm-pod' })).toBeNull()
    expect(toyModelFor({ type: 'tool', tool: 'quarry-charge' })).toBe(quarryModel)
    expect(toyModelFor({ type: 'tool', tool: 'compiler' })).toBe(compilerModel)
  })
})
