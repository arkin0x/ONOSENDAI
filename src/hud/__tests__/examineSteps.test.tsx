/**
 * examineSteps.test.tsx: a block on EXAMINE's sheet with a blueprint of its own, held here, opens that one, and the
 * arrow in the header goes back to the very place, however deep (hud/blueprint/ExamineSteps.tsx). A block with none,
 * and one whose blueprint is not held, are the plain tiles they always were. Mounted with no DOM: the strip's scroll
 * is a record the test fills in.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis

import { createElement } from 'react'
import type { NostrEvent } from '../../lib/events'
import type { BlueprintCard } from '../../lib/blueprint/blueprintDb'
import type { Arrangement } from '../../lib/blueprint/format'
import { SHIP_GIFTS, giftRecord, type GameGift } from '../../lib/blueprint/gameBlueprint'
import { makerSecret } from '../../lib/blueprint/make'
import { MATERIAL_GIFTS } from '../../lib/materials/materialGifts'
import { COIL, HULLPLATE, THRUSTER } from '../../lib/materials/materialRecipes'
import { SAILFIN } from '../../lib/ships/shipDef'
import { modalCount } from '../../hooks/useEscape'
import { useBlueprints } from '../../store/useBlueprints'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { BlueprintExamine, cardViews } from '../blueprint/BlueprintsModal'
import { cardOfBlock } from '../blueprint/ExamineSteps'

const me = 'a'.repeat(64)
const gift = (id: string): GameGift => [...SHIP_GIFTS, ...MATERIAL_GIFTS].find((g) => g.cardId === id)!
const card = async (id: string, recipe?: Arrangement, title?: string): Promise<BlueprintCard> => {
  const g = gift(id), record = await giftRecord({ ...g, ...(recipe ? { recipe } : {}), ...(title ? { title } : {}) }, {})
  return { rowKey: `${me}/${id}`, owner: me, lookup: g.lookup, record: record as unknown as NostrEvent, source: 'game', at: 1, prizeKind: g.prize.type } as unknown as BlueprintCard
}
const hold = (...cards: BlueprintCard[]): void => useBlueprints.setState({ owner: me, cards, toys: [] })
const one = (...ids: number[]): Arrangement => ({ size: [ids.length, 1, 1], cells: Uint16Array.from(ids) })

let closed = 0
const open = (c: BlueprintCard): Promise<Mounted> => mount(createElement(BlueprintExamine, { card: c, views: cardViews(c)!, onClose: () => { closed++ } }))
type Strip = Host & { scrollLeft: number; scrollTop: number }
const strip = (m: Mounted): Strip => m.all().find((h) => /^bp-ex__wrap( |$)/.test(String(h.props.className))) as Strip
const titles = (m: Mounted): string[] => m.all().filter((h) => h.props.className === 'bp-ex__name').map(textOf)
const back = (m: Mounted): Host | undefined => m.all().find((h) => h.props.className === 'bp-ex__back')
const parts = (m: Mounted, name: string): Host[] => m.all().filter((h) => /^bp-ex__part( |$)/.test(String(h.props.className)) && h.children.some((c) => typeof c !== 'string' && c.props.className === 'bp-ex__pname' && textOf(c) === name))
const press = async (h: Host | undefined): Promise<void> => { (h!.props.onClick as () => void)(); await settled() }
const at = (m: Mounted, left: number, top: number): void => { Object.assign(strip(m), { scrollLeft: left, scrollTop: top }) }
const place = (m: Mounted): [number, number] => [strip(m).scrollLeft, strip(m).scrollTop]

beforeEach(() => { closed = 0 })
afterEach(() => { useBlueprints.setState({ cards: [], toys: [] }) })

describe('a block with a blueprint of its own', () => {
  it('opens it, from KNOWN MATERIALS and from each layer, the whole tile its button; a plain block is the tile it was', async () => {
    const ship = await card(SAILFIN.cardId)
    hold(ship, ...(await Promise.all(MATERIAL_GIFTS.map((g) => card(g.cardId)))))
    const m = await open(ship)
    for (const name of ['Hullplate', 'Darkglass', 'Strut', 'Coil', 'Thruster', 'Lens']) {
      const tiles = parts(m, name)
      // The list's, and one in each layer that takes it.
      expect(tiles.length, name).toBeGreaterThan(1)
      for (const t of tiles) { expect(t.type, name).toBe('button'); expect(typeof t.props.onClick, name).toBe('function') }
    }
    for (const t of parts(m, 'Glowcore')) { expect(t.type).toBe('div'); expect(t.props.className).toBe('bp-ex__part'); expect(t.props.onClick).toBeUndefined() }
    expect(back(m)).toBeUndefined()
    await press(parts(m, 'Hullplate').at(-1))
    expect(titles(m)).toEqual(['Hullplate'])
    expect(back(m)?.type).toBe('button')
    // Hullplate is made of plain blocks alone.
    expect(m.all().filter((h) => /bp-ex__part--go/.test(String(h.props.className)))).toEqual([])
    await m.unmount()
  })

  it('one whose blueprint is not held looks and does as a plain block', async () => {
    const ship = await card(SAILFIN.cardId), coil = await card('game:coil')
    hold(ship, coil)
    const m = await open(ship)
    expect(parts(m, 'Coil')[0]!.type).toBe('button')
    const tile = (name: string): unknown => { const t = parts(m, name)[0]!; return [t.type, Object.keys(t.props).sort(), t.props.className, t.children.length] }
    for (const name of ['Hullplate', 'Thruster', 'Lens']) expect(tile(name), name).toEqual(tile('Glowcore'))
    await m.unmount()
  })

  it('is the material\'s own card: the smaller Hullplate first, the bulk one where it is the one held; never a player\'s that borrows its name', async () => {
    const [small, bulk] = [await card('game:hullplate'), await card('game:hullplate-bulk')]
    expect(cardOfBlock([bulk, small], HULLPLATE)).toBe(small)
    expect(cardOfBlock([bulk], HULLPLATE)).toBe(bulk)
    expect(cardOfBlock([{ ...small, source: 'found' }], HULLPLATE)).toBeNull()
    expect(cardOfBlock([small, bulk], 42)).toBeNull()
  })
})

describe('the way back', () => {
  it('each sheet where it was left, sideways and down; the first with no arrow; one sheet and one window at a time', async () => {
    const ship = await card(SAILFIN.cardId)
    hold(ship, await card('game:thruster'), await card('game:coil'))
    const m = await open(ship)
    at(m, 1234, 56)
    await press(parts(m, 'Thruster')[1])
    expect(titles(m)).toEqual(['Thruster'])
    at(m, 310, 7)
    await press(parts(m, 'Coil')[0])
    expect(titles(m)).toEqual(['Coil'])
    expect(m.all().filter((h) => h.props.role === 'dialog')).toHaveLength(1)
    expect(modalCount()).toBe(1)
    await press(back(m))
    expect(titles(m)).toEqual(['Thruster'])
    expect(place(m)).toEqual([310, 7])
    await press(back(m))
    expect(titles(m)).toEqual(['The Sailfin'])
    expect(place(m)).toEqual([1234, 56])
    expect(back(m)).toBeUndefined()
    expect(closed).toBe(0)
    await m.unmount()
  })

  it('A to B to A to B, fifty deep, and every one of them back in its own place', async () => {
    const a = await card('game:coil', one(THRUSTER, 42)), b = await card('game:thruster', one(COIL, 42))
    hold(a, b)
    const m = await open(a)
    for (let i = 0; i < 50; i++) {
      expect(titles(m)).toEqual([i % 2 ? 'Thruster' : 'Coil'])
      at(m, 1000 + i, i)
      await press(parts(m, i % 2 ? 'Coil' : 'Thruster')[0])
    }
    expect(m.all().filter((h) => h.props.role === 'dialog')).toHaveLength(1)
    for (let i = 49; i >= 0; i--) {
      await press(back(m))
      expect(titles(m)).toEqual([i % 2 ? 'Thruster' : 'Coil'])
      expect(place(m), String(i)).toEqual([1000 + i, i])
    }
    expect(back(m)).toBeUndefined()
    await m.unmount()
  })

  it('the focus lands on the tile it was left by, in the list or in a layer; on none where that tile opens nothing any more', async () => {
    // The strip's own search, which a host here has not: its tiles in order, each telling when it takes the focus.
    let focused: Host | null = null
    const under = (h: Host): Host[] => h.children.flatMap((c) => (typeof c === 'string' ? [] : [c, ...under(c)]))
    Object.defineProperty(Object.prototype, 'querySelectorAll', { configurable: true, value(this: Host) {
      return under(this).filter((h) => /^bp-ex__part( |$)/.test(String(h.props.className))).map((h) => Object.assign(h, { tagName: h.type.toUpperCase(), focus: () => { focused = h } }))
    } })
    try {
      const ship = await card(SAILFIN.cardId), coil = await card('game:coil'), thruster = await card('game:thruster')
      hold(ship, coil, thruster)
      const m = await open(ship)
      const leaveBy = async (t: Host): Promise<void> => { (t.props.onClick as (e: unknown) => void)({ currentTarget: t }); await settled() }
      for (const n of [0, 1]) {
        await leaveBy(parts(m, 'Thruster')[n]!)
        expect(focused).toBeNull()
        await press(back(m))
        expect(focused).toBe(parts(m, 'Thruster')[n])
        focused = null
      }
      await leaveBy(parts(m, 'Thruster')[0]!)
      hold(ship, coil)
      await settled()
      expect(titles(m)).toEqual(['The Sailfin'])
      expect(focused).toBeNull()
      await m.unmount()
    } finally { delete (Object.prototype as { querySelectorAll?: unknown }).querySelectorAll }
  })

  it('your own blueprint comes back in the view it was left in, MAKER or FINDER', async () => {
    const coil = await card('game:coil'), arr = one(COIL, 42)
    const mine = { ...(await card('game:strut', arr)), rowKey: `${me}/mine`, source: 'made', secret: makerSecret(arr, new Uint8Array(32)) } as BlueprintCard
    hold(mine, coil)
    const m = await open(mine)
    const radio = (n: number): Host => m.all().filter((h) => h.props.role === 'radio')[n]!
    await press(radio(1))
    await press(parts(m, 'Coil')[0])
    await press(back(m))
    expect(radio(1).props['aria-checked']).toBe(true)
    await m.unmount()
  })

  it('the ✕ closes them all, once, and the next opening starts anew', async () => {
    const ship = await card(SAILFIN.cardId)
    hold(ship, await card('game:thruster'), await card('game:coil'))
    const m = await open(ship)
    await press(parts(m, 'Thruster')[0])
    await press(parts(m, 'Coil')[0])
    await press(m.all().find((h) => /modal-close/.test(String(h.props.className))))
    expect(closed).toBe(1)
    await m.unmount()
    expect(modalCount()).toBe(0)
    const again = await open(ship)
    expect(titles(again)).toEqual(['The Sailfin'])
    expect(back(again)).toBeUndefined()
    await again.unmount()
  })

  it('a blueprint no longer held is stepped over, one changed meanwhile shows as it is now, and one gone from under you leaves you on the sheet before', async () => {
    const ship = await card(SAILFIN.cardId), coil = await card('game:coil', one(THRUSTER)), thruster = await card('game:thruster', one(COIL))
    hold(ship, coil, thruster)
    const m = await open(ship)
    at(m, 900, 3)
    await press(parts(m, 'Thruster')[0])
    await press(parts(m, 'Coil')[0])
    // Gone while another sheet is over it.
    hold(ship, coil)
    await settled()
    expect(titles(m)).toEqual(['Coil'])
    // Drawn again while it is up.
    hold(ship, await card('game:coil', one(42), 'Coil, redrawn'))
    await settled()
    expect(titles(m)).toEqual(['Coil, redrawn'])
    await press(back(m))
    expect(titles(m)).toEqual(['The Sailfin'])
    expect(place(m)).toEqual([900, 3])
    await press(parts(m, 'Coil')[0])
    hold(ship)
    await settled()
    expect(titles(m)).toEqual(['The Sailfin'])
    expect(back(m)).toBeUndefined()
    await m.unmount()
  })

  it('from every place that opens a sheet: none draws one but through the steps', () => {
    const src = fileURLToPath(new URL('../../', import.meta.url))
    const draws = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx$/.test(f) && !/__tests__/.test(f) && /<ExamineSheet\b/.test(readFileSync(src + f, 'utf8')))
    expect(draws).toEqual(['hud/blueprint/ExamineSteps.tsx'])
  })
})
