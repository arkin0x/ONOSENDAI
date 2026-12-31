/**
 * bagLayout2.test.tsx - the owner's second round on the BAG's layout (2026-12-05 evening;
 * onosendai/bag-shards/OWNER-ASK-2026-12-05-evening.md), on the real bag with no DOM:
 *
 * - the tabs: MINING, BLUEPRINTS, SHARDS, ITEMS, then MAKE; RESOURCES is MINING wherever it shows;
 * - MINING: TOOLS (the Compiler and the Quarry Charges, always, on the hotbar or not) over BLOCKS, each a heading;
 * - ITEMS: KEY ITEMS first, then OTHER LOOT, right under the tabs; KEY ITEMS' MINE / FEED, OTHER LOOT's kinds and
 *   BLUEPRINTS' TOOLS / MATERIALS / SHARDS / OBTAINED / MY DESIGNS / BUILT are buttons acting as tabs in SHARDS' MINE / FEED look (ChipTabs);
 * - the words gone: no "Tap a ... to equip it in slot n" or "... to place or equip it" on any tab, no name repeated
 *   and no "You didn't make this." when something is picked (the reason is PLACE's tooltip), no fade over KEY ITEMS'
 *   line;
 * - EQUIP stands left of PLACE and says only EQUIP; PLACE wears no pin;
 * - the slot outline (terrain/slotPulseState.ts, terrain/SlotPulse.tsx) on every way into a slot: EQUIP, a tap in a bag
 *   opened for an empty slot, a block's tap, a drop on a slot, a number key over a tile, a tool's tile; never on a
 *   refusal; with reduced motion it only fades;
 * - a message's row picture is the world's sealed letter, one picture for every message, never a lucide icon.
 *
 * Measured in a real browser: bagLayout2Browser.test.tsx. No network.
 */

import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { ShardModel } from 'sno-core/shards'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
vi.mock('../../lib/contacts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/contacts')>()), followsOf: vi.fn(async () => []), fetchContacts: vi.fn(async () => []) }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', () => ({
  onAuthChange: () => () => {},
  onCanonicalSignIn: () => () => {},
  signInFailed: () => false,
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryEach: vi.fn(async () => []),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../hud/ShardThumb', async (orig) => {
  const { createElement: h } = await import('react')
  return { ...(await orig() as object), ShardThumb: ({ shard }: { shard?: { name?: string } }) => h('i', { 'data-thumb': shard?.name ?? '' }) }
})

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { mountItemsAndBag, shutBag } from '../../test/bagMount'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useWorkshop } from '../../store/useWorkshop'
import { useInventory } from '../../store/useInventory'
import { useCyberspace } from '../../store/useCyberspace'
import { useShardFolders } from '../../store/useShardFolders'
import { modelRef } from '../../hud/ShardFolders'
import { EMPTY_TREE } from '../../lib/shardFolders'
import { COMPILER_ID, QUARRY_ID, emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { heldAt } from '../../lib/terrain/hotbarSlots'
import { blockName } from '../../lib/terrain/blocks'
import { BAG_TABS, InventorySheet, MINING_BLOCKS, MINING_MATERIALS, MINING_TOOLS, MINING_VEHICLES, heldKinds } from '../TerrainView'
import { bagClosed, useBagOpen } from '../bagOpen'
import { HeldFace, ToSlotButton, sendByKey, slotDropProps, SLOT_DRAG_TYPE } from '../SlotStrip'
import { pulseSlot, useSlotPulse } from '../slotPulseState'
import { PULSE_MS, PULSE_STILL_MS, SlotPulse, slotElement } from '../SlotPulse'
import { ItemThumb } from '../../hud/ItemThumb'
import { MESSAGE_PICTURE, MESSAGE_PICTURE_SMALL, messagePictureFor } from '../../hud/MessageThumb'
import { ChipTabs } from '../../hud/ui/ChipTabs'
import { KEY_ITEMS_NOTE } from '../../hud/InventoryPanel'
import '../../hud/blueprint/BlueprintsModal'
import { RESOURCES_LABEL } from '../../hud/ResourcesSection'
import { forgeKey } from '../../lib/chests'
import { keyInnerTemplate, messageInnerTemplate } from '../../lib/hidden'
import { heldFromForged, type HeldItem } from '../../lib/inventory'
import type { NostrEvent } from '../../lib/events'

const CSS = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
const cls = (h: Host): string => String(h.props.className ?? '')
const has = (h: Host, c: string): boolean => cls(h).split(' ').includes(c)
const shard = (id: string, name: string, at: number): ShardModel => ({ id, name, vertices: [[0, 0, 0]], faces: [], updatedAt: at } as unknown as ShardModel)
const bar = (hotbar: number[], extra: Partial<Inventory> = {}): Inventory => ({ ...emptyInventory(), hotbar: [...hotbar, ...new Array(9 - hotbar.length).fill(0)], counts: { 5: 3, 7: 2 }, ...extra })
const session = (): TerrainSession => {
  const cs = useCyberspace.getState()
  return { owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession
}
/** The worded tabs' words, MAKE's printed key left out. */
const tabWords = (m: Mounted): string[] => m.all().filter((h) => has(h, 'terrain-sheet__tab')).map((h) => [h.props.children].flat().filter((c) => typeof c === 'string').join(''))
/** The words of a tab strip's tabs, by its accessible name. */
const stripTabs = (m: Mounted, label: string): Host[] => {
  const list = m.all().find((h) => h.props.role === 'tablist' && h.props['aria-label'] === label)
  return list ? m.all().filter((h) => h.props.role === 'tab' && String(h.props.id ?? '').length > 0 && isUnder(h, list)) : []
}
const isUnder = (h: Host, root: Host): boolean => {
  const walk = (n: Host | string): boolean => typeof n !== 'string' && (n === h || n.children.some(walk))
  return walk(root)
}
/** A row of buttons acting as tabs (hud/ui/ChipTabs.tsx), by its accessible name. */
const stripOf = (m: Mounted, label: string): Host | undefined => m.all().find((h) => h.props.role === 'tablist' && h.props['aria-label'] === label)
/** A row in SHARDS' MINE / FEED look: the chips' row, every button in it the house chip. */
const chipRow = (m: Mounted, label: string): boolean => {
  const row = stripOf(m, label)
  const tabs = row ? m.all().filter((h) => h.props.role === 'tab' && isUnder(h, row)) : []
  return !!row && has(row, 'bagshards__chips') && tabs.length > 0 && tabs.every((t) => has(t, 'bagshards__chip') && has(t, 'chamfered'))
}
/** The line over the list: its buttons, left to right. */
const lineButtons = (m: Mounted): Host[] => {
  const line = m.all().find((h) => has(h, 'bagpick'))
  if (!line) return []
  const out: Host[] = []
  const walk = (n: Host | string): void => { if (typeof n === 'string') return; if (n.type === 'button') out.push(n); n.children.forEach(walk) }
  walk(line)
  return out
}
/** Press the button whose accessible name is `label` (a MINING tile's words are its name and count). */
const pressNamed = async (m: Mounted, label: string): Promise<void> => {
  const b = m.all().find((h) => h.type === 'button' && h.props['aria-label'] === label)
  if (!b) throw new Error(`no button named ${label}`)
  ;(b.props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } })
  await settled()
}
/** Every word a tab shows, for the words that must be gone. */
const allText = (m: Mounted): string => m.all().map((h) => h.children.filter((c) => typeof c === 'string').join(' ')).join(' | ') + textOf(m.all()[0]!)

beforeEach(() => {
  setTerrainSession(session())
  useWorkshop.setState({ shards: [shard('lamp', 'Lantern', 2), shard('torch', 'Torch', 1)] })
  useTerrain.setState({ sheet: true, message: null, inventory: bar([COMPILER_ID, QUARRY_ID, 5], { compiler: 'made', charges: 3, slot: 2 }) })
  bagClosed()
  useBagOpen.setState({ lastFill: null })
  useSlotPulse.setState({ slot: null, n: 0 })
})
afterEach(() => {
  vi.unstubAllGlobals()
  setTerrainSession(null)
  useTerrain.setState({ sheet: false, inventory: emptyInventory() })
})

describe('the tabs', () => {
  it('MINING, BLUEPRINTS, SHARDS, ITEMS, then MAKE; RESOURCES is said nowhere, the menu\'s heading included', async () => {
    expect(BAG_TABS.map((t) => t.word)).toEqual(['MINING', 'BLUEPRINTS', 'SHARDS', 'ITEMS', 'MAKE'])
    expect(RESOURCES_LABEL).toBe('MINING')
    const m = await mount(createElement(InventorySheet))
    try {
      expect(tabWords(m)).toEqual(['MINING', 'BLUEPRINTS', 'SHARDS', 'ITEMS', 'MAKE'])
      for (const t of BAG_TABS) {
        await m.press(new RegExp(`^${t.word}`))
        expect(allText(m), `${t.word}`).not.toMatch(/RESOURCES/)
      }
    } finally { await m.unmount() }
  })
})

describe('MINING', () => {
  it('TOOLS, the Compiler and the Quarry Charges, over BLOCKS: each a heading, the tools shown while they are on the hotbar', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      const heads = m.all().filter((h) => has(h, 'bagsection'))
      expect(heads.map((h) => textOf(h))).toEqual([MINING_TOOLS, MINING_BLOCKS])
      // Both tools are on the hotbar (slots 1 and 2) and still in the bag, in that order, before every block.
      const tiles = m.all().filter((h) => h.type === 'button' && has(h, 'terrain-kind'))
      expect(tiles.map((h) => textOf(h).replace(/\s+/g, ' ').trim())).toEqual(['Compiler', 'Quarry Charge3', `${blockName(5)}3`, `${blockName(7)}2`])
    } finally { await m.unmount() }
  })

  it('a tap on the Compiler or the charges chooses the slot each keeps, and its outline closes in on it', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await pressNamed(m, 'The Compiler: choose it')
      expect(useTerrain.getState().inventory.slot).toBe(0)
      expect(useSlotPulse.getState()).toMatchObject({ slot: 0, n: 1 })
      await pressNamed(m, 'Quarry Charges, 3: choose them')
      expect(useTerrain.getState().inventory.slot).toBe(1)
      expect(useSlotPulse.getState()).toMatchObject({ slot: 1, n: 2 })
    } finally { await m.unmount() }
  })

  it('the headings\' words are white, as every word in the bag; the rule stays mint', () => {
    expect(CSS).toMatch(/\.bagsection__word \{ flex: none; color: #fff; \}/)
    expect(CSS).toMatch(/\.bagsection__rule \{[^}]*rgba\(124, 255, 196/)
  })

  it('no TOOLS heading with no tools; a refusal stands at the first heading\'s end, in its own height', async () => {
    useTerrain.setState({ inventory: bar([5]) })
    const m = await mount(createElement(InventorySheet))
    try {
      expect(m.all().filter((h) => has(h, 'bagsection')).map((h) => textOf(h))).toEqual([MINING_BLOCKS])
      useBagOpen.setState({ refusal: 'Your hotbar is still loading.' })
      await settled()
      const status = m.all().find((h) => has(h, 'bagsection__status'))!
      expect(textOf(status)).toBe('Your hotbar is still loading.')
    } finally { await m.unmount() }
  })

  // Owner, 2026-12-23: "Materials should get their own separate category below the blocks section here."
  /** MINING from the top: each heading, each tile's words, and the sync line, in the order drawn. */
  const drawn = (m: Mounted): string[] => m.all().flatMap((h) => (
    has(h, 'bagsection') ? [`# ${textOf(h)}`]
      : h.type === 'button' && has(h, 'terrain-kind') ? [textOf(h).replace(/\s+/g, ' ').trim()]
        : has(h, 'terrain-invsync-wrap') ? ['sync'] : []))
  const GIBSONITE = 43
  const COIL = 68
  const VOIDPEARL = 193

  it('MATERIALS over BLOCKS (owner, 2026-12-29): the materials held, in it alone, in the same tiles; the sync line last', async () => {
    useTerrain.setState({ inventory: { ...bar([5]), counts: { 5: 3, [GIBSONITE]: 7, 64: 40, [COIL]: 3, 70: 0, [VOIDPEARL]: 12 } } })
    const m = await mount(createElement(InventorySheet))
    try {
      expect(drawn(m)).toEqual([
        `# ${MINING_MATERIALS}`, 'Hullplate40', 'Coil3',
        `# ${MINING_BLOCKS}`, `${blockName(5)}3`, `${blockName(GIBSONITE)}7`, `${blockName(VOIDPEARL)}12`, 'sync',
      ])
      const tiles = m.all().filter((h) => h.type === 'button' && has(h, 'terrain-kind'))
      const handlers = (h: Host): string[] => Object.keys(h.props).filter((k) => k.startsWith('on')).sort()
      expect(new Set(tiles.map((h) => handlers(h).join())).size).toBe(1)
      // A tap on a material equips it in the chosen slot, as a block's does.
      useTerrain.getState().selectSlot(7)
      await settled()
      await pressNamed(m, 'Coil, 3: equip it')
      expect(useTerrain.getState().inventory.hotbar[7]).toBe(COIL)
    } finally { await m.unmount() }
  })

  it('TOOLS, then VEHICLES, then MATERIALS, then BLOCKS (owner, 2026-12-29): every ship owned is a vehicle, from the ship registry; the Ammo Can stays a tool', async () => {
    const { VEHICLE_KINDS, SAILFIN, BRAWLER, SKIFF, isVehicleItem } = await import('../../lib/ships/shipDef')
    // The Hornet's colorways are kinds of their own (lib/ships/shipDef.ts HORNET_PAINTED): each one owned is a vehicle.
    expect(VEHICLE_KINDS.map((k) => k.id)).toEqual(['sailfin', 'skiff', 'brawler', 'hornet', 'hornetglow', 'hornetgibson', 'hornetrelic', 'hornetvoid', 'hornetaurora', 'hornetchrono', 'hornetchrome', 'hornetgenesis'])
    expect(isVehicleItem(BRAWLER.itemId) && isVehicleItem(SKIFF.itemId)).toBe(true)
    expect(isVehicleItem(COMPILER_ID)).toBe(false)
    useTerrain.setState({ inventory: { ...bar([COMPILER_ID, 5], { compiler: 'made', ammoCans: 2, ships: { [SAILFIN.id]: 'made', [BRAWLER.id]: 'made' } }), counts: { 5: 3, [COIL]: 3 } } })
    const m = await mount(createElement(InventorySheet))
    try {
      expect(drawn(m)).toEqual([
        `# ${MINING_TOOLS}`, 'Compiler', 'Ammo Can2',
        `# ${MINING_VEHICLES}`, 'Sailfin', 'Brawler',
        `# ${MINING_MATERIALS}`, 'Coil3',
        `# ${MINING_BLOCKS}`, `${blockName(5)}3`, 'sync',
      ])
    } finally { await m.unmount() }
  })

  it('no material held, no MATERIALS; only materials held, BLOCKS says it is empty', async () => {
    useTerrain.setState({ inventory: { ...bar([5]), counts: { 5: 3, [COIL]: 0 } } })
    const m = await mount(createElement(InventorySheet))
    try {
      expect(drawn(m)).toEqual([`# ${MINING_BLOCKS}`, `${blockName(5)}3`, 'sync'])
      useTerrain.setState({ inventory: { ...bar([]), counts: { [COIL]: 3 } } })
      await settled()
      expect(drawn(m)).toEqual([`# ${MINING_MATERIALS}`, 'Coil3', `# ${MINING_BLOCKS}`, 'sync'])
      expect(m.says('Nothing yet: mine a block to carry it.')).toBe(true)
    } finally { await m.unmount() }
  })

  it('every kind held is in one of the two, a later revision\'s included', () => {
    const counts = Object.fromEntries(Array.from({ length: 254 }, (_, i) => [i + 1, i + 1]))
    const { blocks, materials } = heldKinds(counts)
    expect([...blocks, ...materials].map(([id]) => id).sort((a, b) => a - b)).toEqual(Array.from({ length: 254 }, (_, i) => i + 1))
    expect(materials.map(([id]) => id).filter((id) => id <= 70)).toEqual([64, 65, 66, 67, 68, 69, 70])
    expect(blocks.some(([id]) => id >= 64 && id <= 70)).toBe(false)
  })
})

describe('ITEMS and BLUEPRINTS: sub-tabs right under the tabs, all one pattern', () => {
  const me = getPublicKey(generateSecretKey())
  const at = { x: 1n, y: 2n, z: 3n }
  const place = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0 as const, height: 4 }
  const holdSome = (): { key: HeldItem; theirs: HeldItem; note: HeldItem } => {
    const sk = generateSecretKey()
    const mine = getPublicKey(sk)
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: mine } })
    const lock = forgeKey('Silver Key')
    const key = heldFromForged(mine, finalizeEvent(keyInnerTemplate(lock, at, 0, 5), sk) as NostrEvent, lock, place, 5)
    const taken = (name: string, signer: Uint8Array, when: number): HeldItem => {
      const ev = finalizeEvent(messageInnerTemplate(`${name} text`, at, 0, when), signer) as NostrEvent
      return { rowKey: `${mine}/${ev.id}`, owner: mine, id: ev.id, type: 'message', name, event: ev, author: ev.pubkey, verified: true, source: 'taken', place, from: { chestId: 'c'.repeat(64), chestName: 'Crate' }, at: when, text: `${name} text` }
    }
    const theirs = taken('their words', generateSecretKey(), 7)
    const note = taken('my words', sk, 6)
    useInventory.setState({ owner: mine, items: Object.fromEntries([key, theirs, note].map((it) => [it.id, it])), storage: 'memory' })
    return { key, theirs, note }
  }
  void me

  it('KEY ITEMS first, then OTHER LOOT; ITEMS opens on KEY ITEMS; the chips stand first in the tab', async () => {
    holdSome()
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press(/^ITEMS$/)
      const chips = m.all().filter((h) => h.props['data-chip'] !== undefined)
      expect(chips.map((h) => h.props['data-chip'])).toEqual(['keys', 'loot'])
      expect(useBagOpen.getState().itemsChip).toBe('keys')
      // The first thing in the tab, before any line or list: the chips' row.
      const body = m.all().find((h) => has(h, 'terrain-sheet__body'))!
      const first = (body.children[0] as Host).children[0] as Host
      expect(has(first, 'bagitems__chiprow')).toBe(true)
    } finally { await m.unmount() }
  })

  it('every row under the bag\'s tabs is SHARDS\' MINE / FEED buttons: ITEMS\' chips, KEY ITEMS\' MINE and FEED, OTHER LOOT\'s kinds, BLUEPRINTS\' lists, SHARDS', async () => {
    holdSome()
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press(/^ITEMS$/)
      expect(stripTabs(m, 'Key items to show').map(textOf)).toEqual(['MINE 1', 'FEED'])
      expect(chipRow(m, 'Kinds of items')).toBe(true)
      expect(chipRow(m, 'Key items to show')).toBe(true)
      // The old row of tag buttons is gone.
      expect(m.all().some((h) => has(h, 'held__tabs'))).toBe(false)
      await m.press(/^OTHER LOOT/)
      expect(stripTabs(m, 'Kinds of loot').map(textOf)).toEqual(['ALL 2', 'MESSAGES 2'])
      expect(chipRow(m, 'Kinds of loot')).toBe(true)
      await m.press(/^BLUEPRINTS$/)
      expect(stripTabs(m, 'Blueprints to show').map(textOf)).toEqual(['TOOLS 0', 'VEHICLES 0', 'MATERIALS 0', 'SHARDS 0', 'OBTAINED 0', 'MY DESIGNS 0', 'BUILT 0'])
      expect(chipRow(m, 'Blueprints to show')).toBe(true)
      await m.press(/^SHARDS$/)
      expect(chipRow(m, 'Whose shards')).toBe(true)
      // No tab look and no key hint left under the bag's own tabs.
      const body = m.all().find((h) => has(h, 'terrain-sheet__body'))!
      expect(m.all().some((h) => has(h, 'tabstrip') || (h.type === 'kbd' && isUnder(h, body)))).toBe(false)
    } finally { await m.unmount() }
  })

  it('one size for every button under the bag\'s tabs: the chip\'s 32px, 11px words and padding, nothing overriding them', () => {
    const chip = CSS.match(/\n\.bagshards__chip \{([^}]*)\}/)?.[1] ?? ''
    expect(chip).toMatch(/flex: none/)
    expect(chip).toMatch(/height: 32px/)
    expect(chip).toMatch(/font-size: 11px/)
    expect(chip).toMatch(/padding: 0 12px/)
    for (const sel of ['chiptabs__tab', 'bagitems__chip', 'bagshards__source']) {
      for (const m of CSS.matchAll(new RegExp(`\\.${sel}[^{,]*\\{([^}]*)\\}`, 'g'))) expect(m[1], sel).not.toMatch(/(^|;)\s*(height|font-size|letter-spacing|padding):/)
    }
    expect(CSS).not.toMatch(/\.tabstrip/)
  })

  it('KEY ITEMS\' line over its rows is white and never faded: its own class, and the list\'s fade only in padding nothing rests in', async () => {
    holdSome()
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press(/^ITEMS$/)
      const lead = m.all().filter((h) => has(h, 'items-modal__lead'))
      expect(lead.map(textOf)).toEqual([KEY_ITEMS_NOTE])
      expect(m.all().some((h) => has(h, 'legend__label'))).toBe(false)
    } finally { await m.unmount() }
    expect(CSS).toMatch(/\.items-modal__lead \{[^}]*color: #fff;/)
    const scroll = CSS.match(/\.bagitems \.items-modal__scroll \{([^}]*)\}/)?.[1] ?? ''
    const fade = Number(scroll.match(/#000 (\d+)px\)/)?.[1])
    const top = Number(scroll.match(/padding: (\d+)px/)?.[1])
    expect(fade).toBeGreaterThan(0)
    expect(top, 'the top padding covers the whole fade').toBeGreaterThanOrEqual(fade)
  })

  it('a row\'s picture stands off its left line by the row\'s own inner padding, its words and buttons as far off its right, ITEMS and BLUEPRINTS alike', () => {
    expect(CSS).toMatch(/\.bagitems \.held__list > \.held__row \{ padding-left: 8px; padding-right: 8px; \}/)
    // The row's own inner padding: 8px (.items-modal .held__list > .held__row).
    expect(CSS).toMatch(/\.items-modal \.held__list > \.held__row \{ padding: 8px 0; \}/)
    // A short screen closes rows up top and bottom only: the left padding stays.
    expect(CSS).toMatch(/\.bagitems \.held__list > \.held__row \{ padding-top: 1px; padding-bottom: 1px; \}/)
  })
})

describe('the words gone', () => {
  it('no tab says "Tap a ... to equip it in slot n" or "... to place or equip it", opened plainly or for an empty slot', async () => {
    const m = await mountItemsAndBag()
    try {
      for (const forSlot of [false, true]) {
        for (const t of BAG_TABS) {
          useTerrain.setState({ sheet: true })
          useBagOpen.setState({ tab: t.id, forSlot })
          await settled()
          const words = allText(m)
          expect(words, `${t.word}${forSlot ? ' for a slot' : ''}`).not.toMatch(/to equip it in slot/)
          expect(words, `${t.word}${forSlot ? ' for a slot' : ''}`).not.toMatch(/to place or equip it/)
          expect(words, `${t.word}${forSlot ? ' for a slot' : ''}`).not.toMatch(/\bTap an? /)
        }
      }
    } finally { await m.unmount(); shutBag() }
  })

  it('both FEEDs: no line and no room kept for one; a refusal floats over the list for its moment, taking no room', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press(/^SHARDS$/)
      useBagOpen.setState({ source: 'feed' })
      await settled()
      expect(m.all().some((h) => has(h, 'bagpick'))).toBe(false)
      const holder = (): Host => m.all().find((h) => has(h, 'bagpick-feed'))!
      expect(holder().props.role).toBe('status')
      expect(textOf(holder())).toBe('')
      expect(allText(m)).not.toMatch(/see who made it|\bTap an? /)
      useBagOpen.setState({ refusal: 'Your hotbar is still loading.' })
      await settled()
      expect(textOf(holder())).toBe('Your hotbar is still loading.')
    } finally { await m.unmount(); useBagOpen.setState({ source: 'mine', refusal: null }) }
    // KEY ITEMS' FEED: the same.
    const k = await mountItemsAndBag({ open: 'keys' })
    try {
      await k.press(/^FEED$/)
      expect(k.all().some((h) => has(h, 'bagpick'))).toBe(false)
      expect(textOf(k.all().find((h) => has(h, 'bagpick-feed'))!)).toBe('')
    } finally { await k.unmount(); shutBag() }
    // The stylesheet: the holder no height and no gap; the words out of the flow.
    expect(CSS).toMatch(/\.bagpick-feed \{ position: relative; z-index: 6; height: 0; margin: 0; overflow: visible; \}/)
    expect(CSS).toMatch(/\.bagpick-feed__words \{\s*position: absolute;/)
  })

  it('found loot picked: no name repeated, no "You didn\'t make this.", and no EQUIP or PLACE, which it cannot be (owner, 2026-12-25)', async () => {
    const sk = generateSecretKey()
    const mine = getPublicKey(sk)
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: mine } })
    const ev = finalizeEvent(messageInnerTemplate('their words', { x: 1n, y: 2n, z: 3n }, 0, 7), generateSecretKey()) as NostrEvent
    const item: HeldItem = { rowKey: `${mine}/${ev.id}`, owner: mine, id: ev.id, type: 'message', name: 'their words', event: ev, author: ev.pubkey, verified: true, source: 'taken', place: { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0, height: 4 }, from: { chestId: 'c'.repeat(64), chestName: 'Crate' }, at: 7, text: 'their words' }
    useInventory.setState({ owner: mine, items: { [item.id]: item }, storage: 'memory' })
    const m = await mountItemsAndBag({ open: 'loot' })
    try {
      const line = (): Host => m.all().find((h) => has(h, 'bagpick'))!
      // Nothing picked: neither is drawn (owner, 2026-12-25: "i dont even want them to show unless they are available").
      expect(lineButtons(m)).toEqual([])
      const row = m.all().find((h) => h.type === 'li' && h.props['data-actions-row'] === item.id)!
      await (row.props.onClick as (e: unknown) => Promise<void> | void)({ target: { closest: () => null }, currentTarget: row })
      await settled()
      expect(useBagOpen.getState().pick).toMatchObject({ key: item.id, entry: null })
      expect(textOf(line())).toBe('')
      expect(lineButtons(m)).toEqual([])
      // Opened for an empty slot, a tap on it equips nothing and says nothing: it is picked, the same tooltip.
      useBagOpen.setState({ pick: null, forSlot: true })
      await settled()
      await (row.props.onClick as (e: unknown) => Promise<void> | void)({ target: { closest: () => null }, currentTarget: row })
      await settled()
      expect(useBagOpen.getState().refusal).toBeNull()
      expect(useBagOpen.getState().pick).toMatchObject({ key: item.id, entry: null })
      expect(useSlotPulse.getState().n).toBe(0)
    } finally { await m.unmount(); shutBag() }
  })
})

describe('a pick never outlives its row (review of #1156)', () => {
  // SHARDS' NEW is always on and acts on no pick: left out here.
  const live = (m: Mounted): boolean[] => lineButtons(m).filter((b) => textOf(b) !== 'NEW').map((b) => !b.props.disabled)
  const input = (m: Mounted, placeholder: string): Host => {
    const h = m.all().find((x) => x.type === 'input' && x.props.placeholder === placeholder)
    if (!h) throw new Error(`no input ${placeholder}`)
    return h
  }
  const type = async (h: Host, value: string): Promise<void> => { (h.props.onChange as (e: unknown) => void)({ target: { value, closest: () => null } }); await settled() }

  it('SHARDS: a search that hides the tile picked lets go of it; PLACE never places the hidden one', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press(/^SHARDS$/)
      await m.press('Lantern')
      expect(live(m)).toEqual([true])
      await type(input(m, 'Search your shards'), 'torch')
      expect(useBagOpen.getState().pick).toBeNull()
      expect(live(m)).toEqual([])
    } finally { await m.unmount(); useBagOpen.setState({ query: '' }) }
  })

  it('SHARDS: a folder that hides the tile picked lets go of it', async () => {
    useShardFolders.setState({ storage: 'memory', tree: { folders: { f1: { id: 'f1', name: 'Lights', parent: null, at: 1 } }, assign: { [modelRef(useWorkshop.getState().shards[0]!)]: 'f1' }, collapsed: {}, alias: {} } })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press(/^SHARDS$/)
      await m.press('Torch')
      expect(live(m)).toEqual([true])
      await m.press(/^Lights$/)
      expect(useBagOpen.getState().folder).toBe('f1')
      expect(useBagOpen.getState().pick).toBeNull()
      expect(live(m)).toEqual([])
    } finally { await m.unmount(); useBagOpen.setState({ folder: null }); useShardFolders.setState({ storage: 'loading', tree: EMPTY_TREE }) }
  })

  it('belt and braces: a pick whose row is not in the list shown leaves PLACE off, however it got there', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press(/^SHARDS$/)
      await m.press('Lantern')
      // The search set straight in the store, past the field that lets go: the pick is kept, but its tile is hidden.
      useBagOpen.setState({ query: 'torch' })
      await settled()
      expect(useBagOpen.getState().pick?.key).toBe('lamp')
      expect(live(m)).toEqual([])
      useBagOpen.setState({ query: '' })
      await settled()
      expect(live(m)).toEqual([true])
    } finally { await m.unmount(); useBagOpen.setState({ query: '' }) }
  })

  /** You, a key you forged (and one archived), and two messages taken from a chest. */
  const holdKeysAndLoot = (): { key: HeldItem; old: HeldItem; note: HeldItem } => {
    const sk = generateSecretKey()
    const mine = getPublicKey(sk)
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: mine } })
    const at = { x: 1n, y: 2n, z: 3n }
    const place = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0 as const, height: 4 }
    const forge = (name: string, when: number): HeldItem => { const lock = forgeKey(name); return heldFromForged(mine, finalizeEvent(keyInnerTemplate(lock, at, 0, when), sk) as NostrEvent, lock, place, when) }
    const key = forge('Silver Key', 5)
    const old = { ...forge('Old Key', 4), archived: 9 }
    const taken = (name: string, when: number): HeldItem => {
      const ev = finalizeEvent(messageInnerTemplate(`${name} text`, at, 0, when), sk) as NostrEvent
      return { rowKey: `${mine}/${ev.id}`, owner: mine, id: ev.id, type: 'message', name, event: ev, author: mine, verified: true, source: 'taken', place, from: { chestId: 'c'.repeat(64), chestName: 'Crate' }, at: when, text: `${name} text` }
    }
    const note = taken('my words', 6)
    const shardLoot = { ...taken('Trampoline', 3), type: 'shard' as const }
    useInventory.setState({ owner: mine, items: Object.fromEntries([key, old, note, shardLoot].map((it) => [it.id, it])), storage: 'memory' })
    return { key, old, note }
  }
  const tapRow = async (m: Mounted, id: string): Promise<void> => {
    const row = m.all().find((h) => h.type === 'li' && h.props['data-actions-row'] === id)
    if (!row) throw new Error(`no row ${id}`)
    await (row.props.onClick as (e: unknown) => Promise<void> | void)({ target: { closest: () => null }, currentTarget: row })
    await settled()
  }

  it('KEY ITEMS: MINE to ARCHIVED lets go of the key picked', async () => {
    const { key } = holdKeysAndLoot()
    const m = await mountItemsAndBag({ open: 'keys' })
    try {
      await tapRow(m, key.id)
      expect(useBagOpen.getState().pick?.key).toBe(key.id)
      await m.press(/^ARCHIVED/)
      expect(useBagOpen.getState().pick).toBeNull()
      expect(live(m)).toEqual([])
    } finally { await m.unmount(); shutBag() }
  })

  it('OTHER LOOT: another kind lets go of the row picked', async () => {
    const { note } = holdKeysAndLoot()
    const m = await mountItemsAndBag({ open: 'loot' })
    try {
      await tapRow(m, note.id)
      expect(useBagOpen.getState().pick?.key).toBe(note.id)
      await m.press(/^SHARDS 1$/)
      expect(useBagOpen.getState().pick).toBeNull()
      expect(live(m)).toEqual([])
    } finally { await m.unmount(); shutBag() }
  })

  it('opened for an empty slot: a tap that could not go in, then one that did, leaves no row marked', async () => {
    const sk = generateSecretKey()
    const mine = getPublicKey(sk)
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: mine } })
    const at = { x: 1n, y: 2n, z: 3n }
    const place = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0 as const, height: 4 }
    const theirs = finalizeEvent(messageInnerTemplate('their words', at, 0, 7), generateSecretKey()) as NostrEvent
    const found: HeldItem = { rowKey: `${mine}/${theirs.id}`, owner: mine, id: theirs.id, type: 'message', name: 'their words', event: theirs, author: theirs.pubkey, verified: true, source: 'taken', place, from: { chestId: 'c'.repeat(64), chestName: 'Crate' }, at: 7, text: 'their words' }
    const lock = forgeKey('Silver Key')
    const key = heldFromForged(mine, finalizeEvent(keyInnerTemplate(lock, at, 0, 5), sk) as NostrEvent, lock, place, 5)
    useInventory.setState({ owner: mine, items: { [found.id]: found, [key.id]: key }, storage: 'memory' })
    const m = await mountItemsAndBag({ open: 'loot' })
    try {
      useBagOpen.setState({ forSlot: true })
      await settled()
      await tapRow(m, found.id)
      expect(useBagOpen.getState().pick?.key).toBe(found.id)
      useBagOpen.setState({ itemsChip: 'keys' })
      await settled()
      // The chip switch let go already; pick it again to be sure the good tap is what clears it.
      useBagOpen.setState({ pick: { tab: 'items', key: found.id, name: found.name, entry: null, why: "You didn't make this." } })
      await tapRow(m, key.id)
      expect(useTerrain.getState().inventory.held?.some((e) => e?.id === key.id)).toBe(true)
      expect(useBagOpen.getState().pick).toBeNull()
    } finally { await m.unmount(); shutBag() }
  })
})

describe('SHARDS\' line', () => {
  it('NEW at the left, then PLACE with no pin; no EQUIP, a tap on a tile equips it in the chosen slot', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press(/^SHARDS$/)
      // Nothing picked: NEW alone, PLACE not drawn until it can act (owner, 2026-12-25).
      expect(lineButtons(m).map(textOf)).toEqual(['NEW'])
      await m.press('Lantern')
      const b = lineButtons(m)
      expect(b.map(textOf)).toEqual(['NEW', 'PLACE'])
      expect(b.every((x) => !x.props.disabled)).toBe(true)
      // PLACE: its word alone, no icon in it.
      expect(b[1]!.children.every((c) => typeof c === 'string' || c.type === '#text')).toBe(true)
      // The chosen slot (3) took it, its outline closing in.
      expect(heldAt(useTerrain.getState().inventory, 2)).toEqual({ kind: 'shard', id: 'lamp', name: 'Lantern' })
      expect(useSlotPulse.getState()).toMatchObject({ slot: 2, n: 1 })
    } finally { await m.unmount() }
  })
})

describe('the slot outline on every way into a slot', () => {
  const lantern = { kind: 'shard' as const, id: 'lamp', name: 'Lantern' }

  it('EQUIP (ToSlotButton, SEED\'s EQUIP too): the slot it went into', async () => {
    const m = await mount(createElement(ToSlotButton, { entry: lantern }))
    try {
      await m.press('EQUIP')
      expect(useSlotPulse.getState()).toMatchObject({ slot: 3, n: 1 })
    } finally { await m.unmount() }
  })

  it('a tap in a bag opened for an empty slot, and a block\'s tap in MINING', async () => {
    useBagOpen.setState({ forSlot: true })
    useTerrain.setState({ inventory: bar([COMPILER_ID, QUARRY_ID, 5], { compiler: 'made', charges: 3, slot: 6 }) })
    const m = await mount(createElement(InventorySheet))
    try {
      await m.press(/^SHARDS$/)
      await m.press('Torch')
      expect(heldAt(useTerrain.getState().inventory, 6)?.id).toBe('torch')
      expect(useSlotPulse.getState()).toMatchObject({ slot: 6, n: 1 })
      await m.press(/^MINING$/)
      useTerrain.getState().selectSlot(7)
      await settled()
      await pressNamed(m, `${blockName(7)}, 2: equip it`)
      expect(useTerrain.getState().inventory.hotbar[7]).toBe(7)
      expect(useSlotPulse.getState()).toMatchObject({ slot: 7, n: 2 })
    } finally { await m.unmount() }
  })

  it('a drop on a slot and a number key over a tile', () => {
    const data = new Map<string, string>([[SLOT_DRAG_TYPE, JSON.stringify(lantern)]])
    const drop = slotDropProps(5)
    drop.onDrop({ dataTransfer: { getData: (t: string) => data.get(t) ?? '', types: [SLOT_DRAG_TYPE] }, preventDefault: () => {} } as never)
    expect(useSlotPulse.getState()).toMatchObject({ slot: 5, n: 1 })
    const key = { code: 'Digit9', metaKey: false, ctrlKey: false, altKey: false, repeat: false, target: null, preventDefault: () => {}, stopImmediatePropagation: () => {} }
    expect(sendByKey({ kind: 'shard', id: 'torch', name: 'Torch' }, key as never)).toBe(true)
    expect(useSlotPulse.getState()).toMatchObject({ slot: 8, n: 2 })
  })

  it('never on a refusal: before the saved hotbar is read nothing goes in, so no slot is outlined', () => {
    // Slots 1 and 2 take anything now (#1157); the refusal that is left is the hotbar still loading.
    setTerrainSession({ ...session(), kept: 'loading' } as TerrainSession)
    expect(useTerrain.getState().toSlot(lantern, 0)).toBe(false)
    useTerrain.getState().assignSlot(7, 1)
    expect(useTerrain.getState().inventory.hotbar[1]).toBe(QUARRY_ID)
    expect(useSlotPulse.getState().n).toBe(0)
    setTerrainSession(session())
    expect(useTerrain.getState().toSlot(lantern, 4)).toBe(true)
    expect(useSlotPulse.getState()).toMatchObject({ slot: 4, n: 1 })
  })
})

describe('the outline itself (SlotPulse)', () => {
  /** A stand-in page: slot `i` at (100 + 50i, 900), 44 square; reduced motion as asked. */
  const page = (reduced: boolean, hiddenFirst = false): void => {
    // A slot: drawn at (100 + 50i, 900), its chamfer cut 6px; a hidden hotbar's copy at the top left, cut 2px.
    const slot = (i: number, hidden = false) => ({ hidden, getClientRects: () => [1], getBoundingClientRect: () => (hidden ? { left: 0, top: 0, width: 10, height: 10, right: 10, bottom: 10 } : { left: 100 + 50 * i, top: 900, width: 44, height: 44, right: 144 + 50 * i, bottom: 944 }) })
    vi.stubGlobal('getComputedStyle', (el: { hidden: boolean }) => ({ visibility: el.hidden ? 'hidden' : 'visible', getPropertyValue: (k: string) => (k === '--chamfer' ? (el.hidden ? '2px' : ' 6px') : '') }))
    vi.stubGlobal('document', { querySelectorAll: (sel: string) => { const i = Number(sel.match(/"(\d)"/)?.[1]); return Number.isInteger(i) ? (hiddenFirst ? [slot(i, true), slot(i)] : [slot(i)]) : [] } })
    vi.stubGlobal('window', Object.assign(globalThis, { matchMedia: (q: string) => ({ matches: reduced && q.includes('reduce'), addEventListener: () => {}, removeEventListener: () => {} }) }))
  }

  it('draws the slot\'s chamfered line exactly round the slot, fixed, then takes it away after the animation', async () => {
    page(false)
    const m = await mount(createElement(SlotPulse))
    try {
      expect(m.all().some((h) => has(h, 'slotpulse'))).toBe(false)
      pulseSlot(4)
      await settled()
      const ring = m.all().find((h) => has(h, 'slotpulse'))!
      expect(ring.props.style).toEqual({ left: 300, top: 900, width: 44, height: 44 })
      expect(ring.props['aria-hidden']).toBe('true')
      expect(has(ring, 'slotpulse--still')).toBe(false)
      // The line in the slot's own chamfered shape: the house chamfer, the slot's cut.
      const line = ring.children[0] as Host
      expect(has(line, 'chamfered') && has(line, 'slotpulse__line')).toBe(true)
      expect(line.props.style).toEqual({ '--chamfer': '6px' })
      await new Promise((r) => setTimeout(r, PULSE_MS + 120))
      expect(m.all().some((h) => has(h, 'slotpulse'))).toBe(false)
    } finally { await m.unmount() }
  })

  it('a hotbar kept but hidden (visibility: hidden) is passed over for the one on screen', async () => {
    page(false, true)
    expect(slotElement(3)?.getBoundingClientRect().left).toBe(250)
    const m = await mount(createElement(SlotPulse))
    try {
      pulseSlot(3)
      await settled()
      const ring = m.all().find((h) => has(h, 'slotpulse'))!
      expect(ring.props.style).toEqual({ left: 250, top: 900, width: 44, height: 44 })
    } finally { await m.unmount() }
  })

  it('with reduced motion: no drawing in, a quick fade', async () => {
    page(true)
    const m = await mount(createElement(SlotPulse))
    try {
      pulseSlot(2)
      await settled()
      const ring = m.all().find((h) => has(h, 'slotpulse'))!
      expect(has(ring, 'slotpulse--still')).toBe(true)
      await new Promise((r) => setTimeout(r, PULSE_STILL_MS + 120))
      expect(m.all().some((h) => has(h, 'slotpulse'))).toBe(false)
    } finally { await m.unmount() }
  })

  it('the stylesheet: fixed, no taps, a transform and an opacity only, about 400ms; reduced motion a fade', () => {
    const rule = CSS.match(/\n\.slotpulse \{([^}]*)\}/)?.[1] ?? ''
    expect(rule).toMatch(/position: fixed/)
    expect(rule).toMatch(/pointer-events: none/)
    expect(rule).toMatch(/animation: slotpulse 400ms/)
    // The glow on the outer box (the ring's clip would cut its own shadow); no border of its own (THE RULE).
    expect(rule).toMatch(/filter: drop-shadow/)
    expect(rule).not.toMatch(/border/)
    expect(CSS).toMatch(/\.slotpulse__line \{[^}]*--border-w: 2px; --border-c: #7cffc4; --fill: transparent;/)
    const frames = CSS.match(/@keyframes slotpulse \{([\s\S]*?)\n\}/)?.[1] ?? ''
    expect(frames).toMatch(/from \{ transform: scale\(1\.\d+\); opacity: 1; \}/)
    expect(frames).toMatch(/to \{ transform: scale\(1\); opacity: 0; \}/)
    expect(frames).not.toMatch(/width|height|left|top|margin/)
    expect(CSS).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\n {2}\.slotpulse \{ animation: slotpulse-still 160ms linear forwards; \}/)
  })

  it('a light module: neither the pulse nor its outline imports a store of the app', () => {
    for (const f of ['../slotPulseState.ts', '../SlotPulse.tsx']) {
      const src = readFileSync(new URL(f, import.meta.url), 'utf8')
      const imports = [...src.matchAll(/^import .* from '([^']+)'/gm)].map((x) => x[1])
      expect(imports.filter((i) => /store|useTerrain|useWorkshop|useInventory/.test(i!)), f).toEqual([])
    }
  })
})

describe('a message\'s picture', () => {
  it('ITEMS\' rows and chests\' contents: the world\'s sealed letter, one baked picture for every message; a coin keeps its icon', async () => {
    // A baked image file (hud/__tests__/messagePicture.bake.test.tsx), not glyphs set as text.
    expect(MESSAGE_PICTURE).toMatch(/message-picture\.png$/)
    expect(MESSAGE_PICTURE_SMALL).toMatch(/message-picture-small\.png$/)
    const m = await mount(createElement('div', null, createElement(ItemThumb, { type: 'message', picture: true }), createElement(ItemThumb, { type: 'message', picture: true }), createElement(ItemThumb, { type: 'message', coin: true, picture: true })))
    try {
      const imgs = m.all().filter((h) => h.type === 'img' && has(h, 'messagethumb__pic'))
      expect(imgs).toHaveLength(2)
      expect(imgs.every((h) => h.props.src === MESSAGE_PICTURE)).toBe(true)
      expect(m.all().filter((h) => h.type === 'svg' && cls(h).includes('itemthumb__icon--message'))).toHaveLength(0)
      expect(m.all().filter((h) => h.type === 'svg' && cls(h).includes('itemthumb__icon--cashu'))).toHaveLength(1)
      // In the house chamfered frame, 80px.
      const frames = m.all().filter((h) => has(h, 'messagethumb'))
      expect(frames.map((h) => String((h.props.style as Record<string, string> | undefined)?.['--chamfer-size'] ?? ''))).toEqual(['80px', '80px'])
    } finally { await m.unmount() }
  })

  it('small (the menu\'s 48px grid): the letter alone, no ring; not asked for (MAKE\'s tile): the line icon, as its neighbours', async () => {
    expect(messagePictureFor(48)).toBe(MESSAGE_PICTURE_SMALL)
    expect(messagePictureFor(80)).toBe(MESSAGE_PICTURE)
    const m = await mount(createElement('div', null, createElement(ItemThumb, { type: 'message', picture: true, size: 48 }), createElement(ItemThumb, { type: 'message' })))
    try {
      expect(m.all().filter((h) => h.type === 'img').map((h) => h.props.src)).toEqual([MESSAGE_PICTURE_SMALL])
      expect(m.all().filter((h) => h.type === 'svg' && cls(h).includes('itemthumb__icon--message'))).toHaveLength(1)
    } finally { await m.unmount() }
    // The callers: ITEMS' rows, a chest's contents and the menu's grid ask for it; MAKE does not.
    const src = (f: string): string => readFileSync(new URL(f, import.meta.url), 'utf8')
    // ITEMS' rows through heldThumbProps, which asks for it for a message that is no coin (#1157; hotbarSlotArt.test.tsx).
    expect(src('../../hud/InventoryPanel.tsx')).toMatch(/<ItemThumb \{\.\.\.heldThumbProps\(item, coin\)\}/)
    expect(src('../../hud/ItemThumb.tsx')).toMatch(/picture: item\.type === 'message' && !coin/)
    expect(src('../../hud/ItemRows.tsx')).toMatch(/<ItemThumb type=\{type\}[^>]*picture \/>/)
    expect(src('../../hud/ItemsGrid.tsx')).toMatch(/size=\{TILE_PX\}[^>]*picture \/>/)
    expect(src('../../hud/BagMake.tsx')).not.toMatch(/<ItemThumb[^>]*picture/)
  })

  it('a message on the hotbar: the small picture in its slot', async () => {
    const sk = generateSecretKey()
    const mine = getPublicKey(sk)
    const ev = finalizeEvent(messageInnerTemplate('my words', { x: 1n, y: 2n, z: 3n }, 0, 7), sk) as NostrEvent
    const item: HeldItem = { rowKey: `${mine}/${ev.id}`, owner: mine, id: ev.id, type: 'message', name: 'my words', event: ev, author: mine, verified: true, source: 'taken', place: { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0, height: 4 }, from: { chestId: 'c'.repeat(64), chestName: 'Crate' }, at: 7, text: 'my words' }
    useInventory.setState({ owner: mine, items: { [item.id]: item }, storage: 'memory' })
    const m = await mount(createElement(HeldFace, { e: { kind: 'item', id: item.id, name: 'my words' }, size: 32 }))
    try {
      const img = m.all().find((h) => h.type === 'img')!
      expect(img.props.src).toBe(MESSAGE_PICTURE_SMALL)
      expect(has(img, 'terrain-slot__thumb')).toBe(true)
    } finally { await m.unmount() }
  })
})

describe('ChipTabs', () => {
  it('the chips\' row; the panel can be named for two rows over one list', async () => {
    const m = await mount(createElement(ChipTabs<'a' | 'b'>, { tabs: [{ id: 'a', label: 'ALL', count: 0 }, { id: 'b', label: 'BEES' }], value: 'a', onChange: () => {}, label: 'Things', idBase: 't', panelId: 'list', dataName: 'kind' }))
    try {
      expect(has(m.all()[0]!, 'bagshards__chips')).toBe(true)
      const tabs = m.all().filter((h) => h.props.role === 'tab')
      expect(tabs.map(textOf)).toEqual(['ALL 0', 'BEES'])
      expect(tabs.map((t) => t.props['aria-controls'])).toEqual(['list', 'list'])
      expect(tabs.map((t) => t.props['data-kind'])).toEqual(['a', 'b'])
    } finally { await m.unmount() }
  })
})
