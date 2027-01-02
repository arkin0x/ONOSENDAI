/**
 * prizeIcon.test.tsx: a blueprint carries the hotbar icon of what it makes (owner, 2026-12-23): in the corner of its
 * picture wherever that is drawn, and on EXAMINE beside how the prize looks in the world. It is the hotbar's own drawing
 * (terrain/PrizeIcon.tsx). A prize not known has one question mark, the same for all of them, for every way its maker
 * can hide it; yours and what you built show what they are.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
}
vi.mock('../blueprint/BlueprintModel', async () => {
  const { createElement: h } = await import('react')
  return { BlueprintModel: () => h('i', { 'data-model': '' }) }
})

import { createElement } from 'react'
import type { NostrEvent } from '../../lib/events'
import type { BlueprintCard } from '../../lib/blueprint/blueprintDb'
import { SHIP_GIFTS, giftRecord, gameGifts, type GameGift } from '../../lib/blueprint/gameBlueprint'
import { FLARE_CARD_ID, gameNoDeploy, gamePrizeName } from '../../lib/blueprint/gameCard'
import { WELL_CARD_ID } from '../../lib/gravityWell/wellItem'
import { recordTemplate, sheetShape, type PrizeReveal, type Sheet } from '../../lib/blueprint/format'
import { drawAxisView, drawIso, drawSection, drawUpright, middleCuts, turnView } from '../../lib/blueprint/draw'
import { blockKind } from '../../lib/terrain/blocks'
import { tileUrl } from '../../lib/terrain/tiles'
import { BLUEPRINT_MARKS, blueprintMark } from '../../lib/blueprint/itemMark'
import { MATERIAL_RECIPES } from '../../lib/materials/materialRecipes'
import { MATERIAL_GIFTS } from '../../lib/materials/materialGifts'
import { SAILFIN } from '../../lib/ships/shipDef'
import { useTerrain } from '../../store/useTerrain'
import { mount, textOf, type Host } from '../../test/elementRoot'
import { BlueprintExamine, BlueprintRow, cardViews } from '../blueprint/BlueprintsModal'
import { IN_THE_HOTBAR, IN_THE_WORLD } from '../blueprint/ExamineSheet'
import { SlotFace } from '../../terrain/SlotStrip'
import { salvageArt } from '../../terrain/salvageArt'
import { UNKNOWN_FACE, PrizeCorner, prizeFaces, shownFace, type PrizeFace } from '../../terrain/PrizeIcon'
import { useBlueprints } from '../../store/useBlueprints'
import { useInventory } from '../../store/useInventory'
import { useWorkshop } from '../../store/useWorkshop'
import { PIC } from '../../test/pictures'

const me = 'a'.repeat(64)
const VIEWS = { iso: PIC, z: PIC, y: PIC, x: PIC }
const gifts = (): GameGift[] => [...new Map([...gameGifts(), ...SHIP_GIFTS, ...MATERIAL_GIFTS].map((g) => [g.cardId, g])).values()]
const gameCard = async (gift: GameGift, views: Partial<typeof VIEWS> = VIEWS): Promise<BlueprintCard> => {
  const record = await giftRecord(gift, gift.hidePrize ? {} : views)
  return { rowKey: `${me}/${gift.cardId}`, owner: me, lookup: gift.lookup, record: record as unknown as NostrEvent, source: 'game', at: 1, prizeKind: gift.prize.type } as unknown as BlueprintCard
}
/** A blueprint of somebody's, its prize shown one way; it borrows the Compiler's card id, which must earn it nothing. */
const playerCard = (reveal: PrizeReveal, name?: string): BlueprintCard => {
  const pictured = reveal === 'silhouette' || reveal === 'render'
  const sheet = { ...sheetShape({ size: [2, 1, 1], cells: Uint16Array.from([1, 42]) }, () => true), lock: 'standard', prize: { reveal, ...(reveal === 'description' ? { text: 'Small and bright.' } : {}), ...(name ? { name } : {}), ...(pictured ? { views: VIEWS } : {}) } } as Sheet
  const t = recordTemplate({ lookup: '5'.repeat(64), sheet, sealed: 'AAAA', title: 'Sky Shrine', createdAt: 1_800_000_000 })
  return { rowKey: `${me}/x`, owner: me, lookup: '5'.repeat(64), record: { ...t, id: 'game:compiler', pubkey: 'b'.repeat(64), sig: '' }, source: 'found', at: 1 } as unknown as BlueprintCard
}
type M = { all: () => Host[]; says: (s: string) => boolean; unmount: () => Promise<void> }
const icons = (m: M): unknown[] => m.all().filter((h) => h.props['data-slot-icon'] !== undefined).map((h) => h.props['data-slot-icon'])
const NOTHING = { items: {}, toys: [], shards: [] }
const entryOf = (card: BlueprintCard): number | null => { const f = prizeFaces(card, cardViews(card)!.record, NOTHING).holder; return f?.kind === 'entry' ? f.id : null }
const captions = (m: M): string[] => m.all().filter((h) => h.type === 'figcaption').map(textOf)
const row = (card: BlueprintCard): Promise<M> => mount(createElement(BlueprintRow, { card, views: cardViews(card)! } as Parameters<typeof BlueprintRow>[0]))
const sheet = (card: BlueprintCard): Promise<M> => mount(createElement(BlueprintExamine, { card, views: cardViews(card)!, onClose: () => {} }))

/** Known prizes with no slot of their own: missiles sit on the Swarm Pod's, a Salvage and the Ammo Cans in the bag. Each shows the picture it has. */
const SLOTLESS = new Set(['game:missile', 'game:missile-battery', 'game:salvage-1', 'game:salvage-2', 'game:salvage-3', 'game:ammo-can'])

describe('the hotbar icon on a blueprint', () => {
  it('every game blueprint carries what it makes, in the list and on the sheet; one with no hotbar slot is on the sheet IN THE WORLD alone', async () => {
    const seen: string[] = []
    for (const gift of gifts()) {
      // The Gravity Well's one card makes whichever Well its middle core gives (lib/gravityWell/wellItem.ts): it shows
      // the Well on its sheet and no hotbar icon of one size, as the owner tested it on the preview (2026-12-31).
      if (gift.cardId === WELL_CARD_ID) {
        const card = await gameCard(gift)
        expect(entryOf(card)).toBeNull()
        const r = await row(card)
        expect(icons(r)).toEqual([])
        await r.unmount()
        const s = await sheet(card)
        expect(icons(s)).toEqual([])
        expect(s.says(IN_THE_HOTBAR)).toBe(false)
        expect(s.says(IN_THE_WORLD)).toBe(true)
        expect(s.says(gamePrizeName(gift.cardId))).toBe(true)
        await s.unmount()
        seen.push(gift.cardId)
        continue
      }
      const card = await gameCard(gift)
      // The beacon flare's guide keeps its prize hidden (its centre block decides the flare): the question mark.
      const flare = gift.cardId === FLARE_CARD_ID
      const slotless = SLOTLESS.has(gift.cardId), id = flare ? 'unknown' : slotless ? 'slotless' : entryOf(card)
      expect(id, gift.cardId).not.toBeNull()
      seen.push(gift.cardId)
      const r = await row(card)
      expect(icons(r), gift.cardId).toEqual([id])
      await r.unmount()
      const s = await sheet(card)
      expect(icons(s), gift.cardId).toEqual(slotless ? [] : [id])
      if (slotless) expect(captions(s), gift.cardId).toEqual([IN_THE_WORLD, 'facing the sun', 'from above', 'from +X'])
      expect(s.says(IN_THE_HOTBAR)).toBe(!slotless && !flare)
      expect(s.says(IN_THE_WORLD)).toBe(!gift.hidePrize)
      // The count stays on it: "7 Quarry Charges".
      expect(s.says(gamePrizeName(gift.cardId))).toBe(true)
      await s.unmount()
    }
    for (const id of ['game:compiler', 'game:quarry-charge', 'game:swarm-pod', 'game:aurora', WELL_CARD_ID, ...MATERIAL_RECIPES.map((m) => m.cardId)]) expect(seen).toContain(id)
    expect(entryOf(await gameCard(SHIP_GIFTS.find((g) => g.cardId === SAILFIN.cardId)!))).toBe(SAILFIN.itemId)
  })

  it('missiles show as their card does, a Salvage as the bag shows it, each tier its own; no pictures yet, no empty slot', async () => {
    const face = async (id: string, views?: object): Promise<PrizeFace | null> => { const card = await gameCard(gifts().find((g) => g.cardId === id)!, views); return prizeFaces(card, cardViews(card)!.record, NOTHING).holder }
    for (const id of ['game:missile', 'game:missile-battery']) {
      expect(await face(id)).toEqual({ kind: 'slotless', src: PIC })
      expect(await face(id, {})).toBeNull()
    }
    for (const t of [1, 2, 3] as const) expect(await face(`game:salvage-${t}`)).toEqual({ kind: 'slotless', src: salvageArt(t) })
    expect(new Set([1, 2, 3].map((t) => salvageArt(t as 1))).size).toBe(3)
  })

  it('it is the hotbar\'s own picture and frame, for each of them', async () => {
    const drawn = (h: Host): unknown => [h.type, h.props.className, h.props.src, h.props.style, h.children.map((c) => (typeof c === 'string' ? c : drawn(c)))]
    const inv = useTerrain.getState().inventory
    for (const gift of gifts()) {
      const id = gift.hidePrize ? null : entryOf(await gameCard(gift))
      if (id === null) continue
      const slot = await mount(createElement('b', null, createElement(SlotFace, { inv: { ...inv, hotbar: [id] }, i: 0 })))
      const corner = await mount(createElement(PrizeCorner, { face: { kind: 'entry', id }, size: 80 }))
      const frame = corner.all().find((h) => /^terrain-slot( |$)/.test(String(h.props.className ?? '')))!
      expect(frame.children.map((c) => drawn(c as Host))).toEqual(slot.all().find((h) => h.type === 'b')!.children.map((c) => drawn(c as Host)))
      // About a third of the picture's side.
      expect((corner.all().find((h) => h.props['data-slot-icon'] === id)!.props.style as { width: number }).width).toBe(29)
      await slot.unmount(); await corner.unmount()
    }
  })

  it('a game blueprint with no pictures yet shows the slot alone, no empty box', async () => {
    const s = await sheet(await gameCard(MATERIAL_GIFTS[0]!, {}))
    expect(captions(s)).toEqual([IN_THE_HOTBAR])
    await s.unmount()
  })
})

describe('a player\'s blueprint: its shard in the slot, unless that is secret', () => {
  const REVEALS: PrizeReveal[] = ['hidden', 'description', 'silhouette', 'render']
  const pictures = (m: M): string[] => m.all().filter((h) => h.type === 'img' && String(h.props.className) === 'terrain-slot__unknown').map((h) => String(h.props.src))
  afterEach(() => { useBlueprints.setState({ toys: [] }); useInventory.setState({ items: {} }); useWorkshop.setState({ shards: [] }) })

  it('hidden or described: one question mark, the same whatever it is and whoever made it; an outline stays an outline; shown, its picture', async () => {
    const marks = new Set<string>()
    for (const reveal of REVEALS) for (const name of [undefined, 'Lantern']) {
      const secret = reveal === 'hidden' || reveal === 'description'
      const card = playerCard(reveal, name)
      const r = await row(card)
      expect(icons(r)).toEqual([secret ? 'unknown' : 'picture'])
      pictures(r).forEach((p) => marks.add(p))
      await r.unmount()
      const s = await sheet(card)
      expect(icons(s)).toEqual([secret ? 'unknown' : 'picture'])
      // No word with the question mark, and how it looks in the world only where its maker shows it as it is.
      expect(captions(s)).toEqual(secret ? [] : reveal === 'render' ? [IN_THE_WORLD, IN_THE_HOTBAR, 'facing the sun', 'from above', 'from +X'] : [IN_THE_HOTBAR, 'isometric', 'facing the sun', 'from above', 'from +X'])
      await s.unmount()
    }
    const flare = await row(await gameCard(gifts().find((g) => g.cardId === FLARE_CARD_ID)!))
    pictures(flare).forEach((p) => marks.add(p))
    await flare.unmount()
    expect(marks.size).toBe(1)
  })

  it('an outline stands in the corner only where the maker chose an outline, never for a hidden or a described prize, whatever pictures came with it', async () => {
    for (const reveal of REVEALS) {
      const face = shownFace(reveal, VIEWS)
      expect(face.kind === 'picture' && face.outline, reveal).toBe(reveal === 'silhouette')
      if (reveal === 'hidden' || reveal === 'description') expect(face).toBe(UNKNOWN_FACE)
      const m = await mount(createElement(PrizeCorner, { face, size: 80 }))
      const srcs = m.all().filter((h) => h.type === 'img').map((h) => String(h.props.src))
      expect(srcs.includes(PIC), reveal).toBe(reveal === 'silhouette' || reveal === 'render')
      await m.unmount()
    }
  })

  it('a finder\'s secret stays secret beside things of the same blocks: another record\'s prize never stands for it', () => {
    const card = playerCard('hidden')
    const read = cardViews(card)!.record
    const other = { rowKey: 't', lookup: card.lookup, prize: { type: 'sno', payload: {} }, record: { ...card.record, id: 'e'.repeat(64) } }
    const item = { from: { chestId: `blueprint:${card.lookup}`, chestName: '' }, shard: {}, event: { pubkey: 'f'.repeat(64), created_at: card.record.created_at } }
    expect(prizeFaces(card, read, { ...NOTHING, items: { i: item }, toys: [other] } as never).holder).toBe(UNKNOWN_FACE)
  })

  it('built: the item it became, as its slot shows it, however it was kept', async () => {
    for (const reveal of REVEALS) {
      const card = { ...playerCard(reveal), built: 1 }
      const item = { from: { chestId: `blueprint:${card.lookup}`, chestName: '' }, shard: {}, event: { pubkey: card.record.pubkey, created_at: card.record.created_at } }
      const have = { ...NOTHING, items: { i: item } } as never
      expect(prizeFaces(card, cardViews(card)!.record, have).holder).toEqual({ kind: 'held', e: { kind: 'item', id: 'i' } } satisfies PrizeFace)
    }
  })

  it('your own: the shard you sealed while it is still here; FINDER keeps showing what a finder sees', () => {
    for (const reveal of REVEALS) {
      const card: BlueprintCard = { ...playerCard(reveal), source: 'made', prizeKind: 'sno', prizeFrom: { kind: 'shard', id: 's1' } }
      const read = cardViews(card)!.record
      const faces = prizeFaces(card, read, { ...NOTHING, shards: [{ id: 's1' }] })
      const secret = reveal === 'hidden' || reveal === 'description'
      if (reveal === 'render') expect(faces.holder?.kind).toBe('picture')
      else expect(faces.holder).toEqual({ kind: 'held', e: { kind: 'shard', id: 's1' } })
      expect(faces.finder?.kind).toBe(secret ? 'unknown' : 'picture')
      // Its shard gone from the workshop: what the record shows.
      expect(prizeFaces(card, read, NOTHING).holder).toEqual(faces.finder)
    }
  })

  it('a found card that says it was made from a shard of yours is not believed', () => {
    const card: BlueprintCard = { ...playerCard('hidden'), prizeFrom: { kind: 'shard', id: 's1' } }
    expect(prizeFaces(card, cardViews(card)!.record, { ...NOTHING, shards: [{ id: 's1' }] }).holder).toBe(UNKNOWN_FACE)
  })
})

describe('the mark in the other corner (owner, 2026-12-23: "something similar for materials, but maybe do that with a different color and icon")', () => {
  const tab = (m: M): Host | undefined => m.all().find((h) => h.props.className === 'bp-item-tab')
  const line = (m: M): string | undefined => (m.all().find((h) => h.type === 'li')!.props.style as Record<string, string>)['--bp-mark']

  it('a tool\'s stays the orange hammer; a material\'s is its own colour and icon; a player\'s blueprint has none', async () => {
    const shape = (m: M): unknown => JSON.stringify(tab(m)!.children.map((c) => (typeof c === 'string' ? c : [c.type, c.props.className])))
    const tool = await row(await gameCard(gifts().find((g) => g.cardId === 'game:compiler')!))
    const material = await row(await gameCard(MATERIAL_GIFTS[0]!))
    const own = await row(playerCard('render', 'Lantern'))
    expect(line(tool)).toBe('#f47000')
    expect(line(material)).toBe(BLUEPRINT_MARKS.material.color)
    expect(shape(material)).not.toBe(shape(tool))
    expect(tab(own)).toBeUndefined()
    expect(own.all().some((h) => String(h.props.className ?? '').split(' ').includes('bp-item'))).toBe(false)
    for (const m of [tool, material, own]) await m.unmount()
  })

  it('every material and nothing else wears the material\'s; the sheet says it by the name', async () => {
    for (const gift of gifts()) {
      const card = await gameCard(gift)
      // The Gravity Well makes a Well, an object you place: the ITEM mark, though its prize is a block.
      expect(blueprintMark(card), gift.cardId).toBe(gift.prize.type === 'block' && gift.cardId !== WELL_CARD_ID ? 'material' : 'tool')
    }
    const s = await sheet(await gameCard(MATERIAL_GIFTS[0]!))
    expect(textOf(s.all().find((h) => h.props.className === 'bp-item-chip')!)).toBe('MATERIAL')
    await s.unmount()
    expect(blueprintMark({ source: 'found', prizeKind: 'block' })).toBeNull()
  })
})

describe('what the prize does, up front (owner, 2026-12-23: "we need to show that up front right away")', () => {
  it('stands under the name in the row, whole and once, and under the title on the sheet, before the settings', async () => {
    for (const gift of gifts()) {
      const card = await gameCard(gift)
      const words = gameNoDeploy(card)
      const r = await row(card)
      const said = textOf(r.all().find((h) => h.type === 'li')!)
      expect(said.split(words), gift.cardId).toHaveLength(2)
      expect(said.indexOf(words)).toBeGreaterThan(-1)
      // The settings after the words (looked for after them: a chip's MATERIAL before words that start with S reads as MATERIALS).
      expect(said.indexOf('MATERIALS', said.indexOf(words) + words.length), gift.cardId).toBeGreaterThan(-1)
      await r.unmount()
      const s = await sheet(card)
      const title = textOf(s.all().find((h) => h.type === 'section')!)
      expect(title.split(words), gift.cardId).toHaveLength(2)
      expect(title.indexOf('MATERIALS', title.indexOf(words) + words.length), gift.cardId).toBeGreaterThan(-1)
      await s.unmount()
    }
  })

  it('a player\'s blueprint has none: only its maker\'s own words, where they stood', async () => {
    const card = playerCard('description')
    const r = await row(card)
    expect(r.all().some((h) => h.props.className === 'bp-items__what')).toBe(false)
    await r.unmount()
    const s = await sheet(card)
    expect(s.all().some((h) => h.props.className === 'bp-ex__what')).toBe(false)
    expect(s.says('Small and bright.')).toBe(true)
    await s.unmount()
  })
})

describe('an unknown block stays unknown on the whole sheet', () => {
  /** Everything on screen: every element, its words and every attribute, labels, tips, pictures and styles included. */
  const everything = (m: M): string => {
    const seen = new WeakSet<object>()
    return JSON.stringify(m.all().filter((h) => h.type !== '#text').map((h) => [h.type, textOf(h), Object.entries(h.props).filter(([k]) => k !== 'children')]), (_k, v: unknown) => {
      if (typeof v === 'function') return 'fn'
      if (v && typeof v === 'object') { if (seen.has(v)) return 'again'; seen.add(v) }
      return v
    })
  }
  const KNOWN = 1
  // Two of them, so the same sheet must come of either.
  const SECRET = [42, 5]
  const SIZE: [number, number, number] = [3, 2, 3]
  /** A 3 by 2 by 3 box of Gridstone with `id` at four places its maker keeps unknown: a corner, an edge, the back and underneath. */
  const HIDE = [0, 4, 8, 17]
  const recordOf = (id: number): Sheet => {
    const cells = Uint16Array.from({ length: 18 }, (_, i) => (HIDE.includes(i) ? id : KNOWN))
    return { ...sheetShape({ size: SIZE, cells }, (i) => !HIDE.includes(i)), lock: 'standard', prize: { reveal: 'hidden' } } as Sheet
  }
  const cardOf = (id: number): BlueprintCard => {
    const t = recordTemplate({ lookup: '7'.repeat(64), sheet: recordOf(id), sealed: 'AAAA', title: 'Sky Shrine', createdAt: 1_800_000_000 })
    return { rowKey: `${me}/y`, owner: me, lookup: '7'.repeat(64), record: { ...t, id: '9'.repeat(64), pubkey: 'b'.repeat(64), sig: '' }, source: 'found', at: 1 } as unknown as BlueprintCard
  }

  it('no name, number, colour or picture of it is in any word, label or attribute, and the sheet is the same whichever block it is', async () => {
    const sheets: string[] = []
    for (const id of SECRET) {
      const card = cardOf(id)
      const m = await sheet(card)
      const all = everything(m)
      sheets.push(all)
      const kind = blockKind(id)!
      expect(all).toContain(blockKind(KNOWN)!.name)
      for (const tell of [kind.name, kind.color, kind.edge, ...[0, 1, 2].map((f) => tileUrl(kind, f))]) if (tell) expect(all.toLowerCase()).not.toContain(String(tell).toLowerCase())
      expect(all).toContain('Still hidden')
      await m.unmount()
    }
    expect(sheets[0]).toBe(sheets[1])
  })

  it('every drawing of it is smoke: no picture of it is asked for, and none of its colours is used', () => {
    const view = cardViews(cardOf(SECRET[0]!))!.finder
    const asked = new Set<number>(), styles = new Set<string>()
    const tiles = { get: (id: number) => { asked.add(id); return null } }
    const own: Record<string, unknown> = {}
    const ctx = new Proxy(own, {
      get: (t, k: string) => (k in t ? t[k] : () => ({ addColorStop: (_: number, c: string) => { styles.add(c.toLowerCase()) } })),
      set: (t, k: string, v) => { t[k] = v; if (typeof v === 'string') styles.add(v.toLowerCase()); return true },
    }) as unknown as CanvasRenderingContext2D
    const at = { x: 0, y: 0, size: 300, height: 300, tiles }
    for (const v of [view, turnView(view)]) for (const cutaway of [false, true]) drawIso(ctx, v, { ...at, cutaway })
    for (const axis of ['x', '-x', 'y', '-y', 'z', '-z'] as const) drawAxisView(ctx, view, axis, at)
    for (let y = 0; y < SIZE[1]; y++) drawSection(ctx, view, y, at)
    for (const cut of Object.values(middleCuts(view.size))) drawUpright(ctx, view, cut, at)
    expect([...asked]).toEqual([KNOWN])
    const kind = blockKind(SECRET[0]!)!
    expect(styles.has(kind.color.toLowerCase())).toBe(false)
    expect(styles.has(blockKind(KNOWN)!.color.toLowerCase())).toBe(true)
  })
})
