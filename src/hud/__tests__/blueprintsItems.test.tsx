/**
 * blueprintsItems.test.tsx: ITEMS › BLUEPRINTS (design page
 * craft-design/block-uses 4). The panel has three kinds side by side, OTHER
 * LOOT, KEY ITEMS and BLUEPRINTS, BLUEPRINTS a well of six smoke-model tiles
 * with NEW on unseen cards. A button or a tile opens the BAG on its BLUEPRINTS
 * tab (unified BAG plan, PR 5: the window went), which lists TOOLS, MATERIALS and SHARDS (what the obtained
 * ones make), OBTAINED (all of them) and MY DESIGNS (made) from the store with each row's three settings in a line, who made it and
 * who left it there; BUILT has the prizes waiting with TAKE and the
 * blueprints built; ARCHIVED holds what was filed away. A row tapped is
 * picked: the bag's line has its EQUIP and PLACE. A row's own actions,
 * EXAMINE, PIN, CHEST and ARCHIVE, always stand on the row, on a phone as
 * on a wide screen, with no ACTIONS button; ARCHIVE leaves UNDO in
 * the row's place. Mounted with no DOM; the canvas model and
 * the sheet are stand-ins.
 */
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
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
// The canvas drawings stand in as plain marks that say what they would draw.
vi.mock('../blueprint/BlueprintModel', async () => {
  const { createElement } = await import('react')
  return {
    BlueprintModel: ({ view, label }: { view: { revealed: Map<number, number> }; label?: string }) =>
      createElement('i', { 'data-model': label ?? '', 'data-shown': view.revealed.size }),
  }
})
vi.mock('../blueprint/ExamineSheet', async (importOriginal) => {
  const { createElement } = await import('react')
  // The words it shares with the list stay real; the sheet is a stand-in.
  return {
    ...(await importOriginal<typeof import('../blueprint/ExamineSheet')>()),
    ExamineSheet: ({ bp, maker }: { bp: { name: string; maker: string; view: { revealed: Map<number, number> }; prize: { name?: string | null } }; maker?: { view: { revealed: Map<number, number> }; prizeName: string | null } }) =>
      createElement('div', { role: 'dialog', 'aria-label': `Examine blueprint ${bp.name}`, 'data-shown': bp.view.revealed.size, 'data-maker-shown': maker ? maker.view.revealed.size : -1, 'data-prize-name': bp.prize.name ?? null }, `by ${bp.maker}`),
  }
})
const placed = vi.hoisted(() => [] as Array<[string, string]>)
vi.mock('../../lib/blueprint/place', () => ({
  startPlaceBlueprint: (card: { rowKey: string }, where: string) => { placed.push([card.rowKey, where]) },
}))

import { createElement } from 'react'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import type { BlueprintCard, ToyRow } from '../../lib/blueprint/blueprintDb'
import { recordTemplate, sheetShape, type Arrangement, type Sheet } from '../../lib/blueprint/format'
import { makerSecret } from '../../lib/blueprint/make'
import { SEEN_SINCE, isNewBlueprint } from '../../lib/itemsSeen'
import { mount, settled, textOf, type Host } from '../../test/elementRoot'
import { useBlueprints } from '../../store/useBlueprints'
import { useCyberspace } from '../../store/useCyberspace'
import { useInventory } from '../../store/useInventory'
import { itemsSeenList, useItemsSeen } from '../../store/useItemsSeen'
import { useShards } from '../../store/useShards'
import { NEW_MARK } from '../ItemsGrid'
import { InventoryPanel, useOpenActions } from '../InventoryPanel'
import { NO_BLUEPRINTS, NO_HELD, cardViews, settingsLine } from '../blueprint/BlueprintsModal'
import { mountItemsAndBag, shutBag, tapRow } from '../../test/bagMount'
import { openBagOn } from '../../terrain/openBag'
import { restoreView, useBagOpen } from '../../terrain/bagOpen'
import { useTerrain } from '../../store/useTerrain'
import { COMPILER_LOOKUP, GAME_GIFTS, GAME_NO_DEPLOY, MISSILE_GIFT, SALVAGE_GIFTS, SHIP_GIFTS, compilerRecord, giftRecord } from '../../lib/blueprint/gameBlueprint'
import { MISSILE_COUNT } from '../../lib/swarm/swarmRules'
import { MATERIAL_GIFTS } from '../../lib/materials/materialGifts'
import { makesOf } from '../../lib/blueprint/gameCard'
import type { PrizeReveal } from '../../lib/blueprint/format'

/** Two blocks side by side: a Gridstone and a Glowcore. */
const ARR: Arrangement = { size: [2, 1, 1], cells: Uint16Array.from([1, 42]) }

let me = ''
let sk: Uint8Array = new Uint8Array()
let was = useCyberspace.getState().identity

/** A signed record: the Glowcore alone shown, the prize as a silhouette, works anywhere. */
function record(title: string, signer: Uint8Array, lookup: string, lock: Sheet['lock'] = 'standard'): NostrEvent {
  const sheet: Sheet = { ...sheetShape(ARR, (i) => i === 1), lock, ...(lock === 'location' ? { height: 4 } : {}), prize: { reveal: 'silhouette', views: { iso: 'data:image/png;base64,AAAA' } } }
  return finalizeEvent(recordTemplate({ lookup, sheet, sealed: 'AAAA', title, createdAt: SEEN_SINCE }), signer) as NostrEvent
}

function made(title: string, held: number, extra: Partial<BlueprintCard> = {}): BlueprintCard {
  const rec = record(title, sk, held.toString(16).padStart(64, '0'))
  return { rowKey: `${me}/${rec.id}`, owner: me, lookup: rec.tags[0]![1]!, record: rec, source: 'made', at: held, secret: makerSecret(ARR, new Uint8Array(32)), ...extra }
}

function found(title: string, held: number, maker: Uint8Array, leftBy?: string, extra: Partial<BlueprintCard> = {}): BlueprintCard {
  const rec = record(title, maker, (held + 1000).toString(16).padStart(64, '0'), 'location')
  return { rowKey: `${me}/${rec.id}`, owner: me, lookup: rec.tags[0]![1]!, record: rec, source: 'found', at: held, ...(leftBy ? { leftBy } : {}), ...extra }
}

const toy = (name: string): ToyRow => ({ rowKey: `${me}/toy-${name}`, owner: me, prize: { type: 'tool', tool: 'compiler' }, name, maker: 'game', lookup: 'f'.repeat(64), at: { x: '0', y: '0', z: '0', plane: 0 }, made: SEEN_SINCE + 50 })

function holdBlueprints(cards: BlueprintCard[], toys: ToyRow[] = []): void {
  useBlueprints.setState({ owner: me, cards, toys, fresh: new Set() })
}

const grids = (m: { all: () => Host[] }): Host[] => m.all().filter((h) => h.props['data-grid'] !== undefined)
function under(h: Host, pick: (n: Host) => boolean): Host[] {
  const out: Host[] = []
  const walk = (n: Host | string): void => {
    if (typeof n === 'string') return
    if (pick(n)) out.push(n)
    n.children.forEach(walk)
  }
  walk(h)
  return out
}
const tiles = (grid: Host): Host[] => under(grid, (n) => n.type === 'button' && typeof n.props['data-tile'] === 'string' && n.props['data-tile'] !== 'more')
const blanks = (grid: Host): Host[] => under(grid, (n) => String(n.props.className ?? '').includes('items-tile--blank'))
const rows = (m: { all: () => Host[] }): Host[] => m.all().filter((h) => h.type === 'li' && (h.props['data-blueprint'] !== undefined || h.props['data-prize'] !== undefined))
const rowOf = (m: { all: () => Host[] }, key: string): Host => rows(m).find((r) => r.props['data-blueprint'] === key)!
const press = async (h: Host): Promise<void> => { (h.props.onClick as () => void)(); await settled() }
const buttonIn = (h: Host, words: string): Host => under(h, (n) => n.type === 'button' && textOf(n) === words)[0]!

beforeEach(async () => {
  ;(globalThis as { indexedDB?: unknown }).indexedDB = new IDBFactory()
  was = useCyberspace.getState().identity
  sk = generateSecretKey()
  me = getPublicKey(sk)
  placed.length = 0
  useCyberspace.setState({ identity: { ...was, pubkey: me }, live: false })
  useShards.setState({ mine: [], discovered: {}, deleted: {} })
  useInventory.setState({ owner: me, items: {}, storage: 'memory' })
  shutBag()
  await itemsSeenList.setOwner(me)
  for (let i = 0; i < 200 && !(useItemsSeen.getState().ready && useItemsSeen.getState().owner === me); i++) await new Promise((r) => setTimeout(r, 1))
  expect(useItemsSeen.getState()).toMatchObject({ owner: me, ready: true })
})
afterEach(() => {
  shutBag()
  useOpenActions.setState({ open: null })
  useBlueprints.setState({ cards: [], toys: [] })
  useCyberspace.setState({ identity: was })
  delete (globalThis as { matchMedia?: unknown }).matchMedia
})

/** A phone's width (under 520px) for what mounts next. */
function onAPhone(): void {
  ;(globalThis as { matchMedia?: unknown }).matchMedia = (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} })
}

describe('the ITEMS panel with BLUEPRINTS', () => {
  it('has three kinds side by side, BLUEPRINTS on the right with its count and a well of six smoke-model tiles, newest first, NEW on unseen ones', async () => {
    const maker = generateSecretKey()
    const old = made('Old Shrine', SEEN_SINCE - 50)
    const cipher = found('Pocket Cipher', SEEN_SINCE + 9, maker)
    const shrine = made('Sky Shrine', SEEN_SINCE + 5)
    const filed = made('Filed Away', SEEN_SINCE + 7, { archived: SEEN_SINCE + 8 })
    holdBlueprints([old, shrine, cipher, filed])
    const m = await mount(createElement(InventoryPanel))
    const buttons = m.all().filter((h) => h.type === 'button' && h.props['data-tile'] === undefined).map(textOf)
    expect(buttons.filter((b) => !/^EXPLAIN|^HIDE|^MINING$/i.test(b))).toEqual(['OTHER LOOT · 0', 'KEY ITEMS · 0', 'BLUEPRINTS · 3'])
    const g = grids(m)
    expect(g.map((x) => x.props['data-grid'])).toEqual(['loot', 'keys', 'blueprints'])
    const bp = g[2]!
    expect(tiles(bp).map((t) => t.props.title)).toEqual(['Pocket Cipher', 'Sky Shrine', 'Old Shrine'])
    expect(blanks(bp)).toHaveLength(3)
    // Your own tile shows every block; a found one what a finder sees.
    expect(under(tiles(bp)[0]!, (n) => n.type === 'i')[0]!.props['data-shown']).toBe(1)
    expect(under(tiles(bp)[1]!, (n) => n.type === 'i')[0]!.props['data-shown']).toBe(2)
    expect(tiles(bp).filter((t) => textOf(t).includes(NEW_MARK)).map((t) => t.props.title)).toEqual(['Pocket Cipher', 'Sky Shrine'])
    await m.unmount()
  })

  it('an empty BLUEPRINTS well says so over six blank tiles', async () => {
    holdBlueprints([])
    const m = await mount(createElement(InventoryPanel))
    const bp = grids(m)[2]!
    expect(textOf(bp)).toBe(NO_BLUEPRINTS)
    expect(blanks(bp)).toHaveLength(6)
    await m.unmount()
  })
})

/** The panel and the bag, the bag opened on BLUEPRINTS (`focus` as a tile would). */
async function openBlueprints(focus: string | null = null): Promise<Awaited<ReturnType<typeof mountItemsAndBag>>> {
  const m = await mountItemsAndBag()
  openBagOn('blueprints', { focus })
  await settled()
  return m
}

describe('the bag\'s BLUEPRINTS', () => {
  it('lists MY DESIGNS and OBTAINED from the store, each row with its maker, who left it, and its three settings; opening it sees every card', async () => {
    const maker = generateSecretKey()
    const placer = getPublicKey(generateSecretKey())
    const shrine = made('Sky Shrine', SEEN_SINCE + 5)
    const cipher = found('Pocket Cipher', SEEN_SINCE + 9, maker, placer)
    holdBlueprints([shrine, cipher])
    const m = await mountItemsAndBag()
    await m.press(/^BLUEPRINTS · 2$/)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('blueprints')
    expect(m.all().find((h) => String(h.props.className ?? '').includes('bagitems--blueprints'))?.props['aria-label']).toBe('Blueprints')
    expect(m.buttons(/^(TOOLS|MATERIALS|SHARDS|OBTAINED|MY DESIGNS|BUILT|ARCHIVED) \d+$/).map(textOf)).toEqual(['TOOLS 0', 'MATERIALS 0', 'SHARDS 1', 'OBTAINED 1', 'MY DESIGNS 1', 'BUILT 0'])
    expect(m.buttons('✕')).toHaveLength(1)
    // MY DESIGNS: yours, by you, its settings as a finder sees them, NEW while the list is open.
    expect(rows(m).map((r) => r.props['data-blueprint'])).toEqual([shrine.rowKey])
    const mine = rowOf(m, shrine.rowKey)
    expect(textOf(mine)).toContain('Sky Shrine')
    expect(textOf(mine)).toContain('by you')
    expect(textOf(mine)).toContain('MATERIALS 1 known / 1 unknown · CONSTRUCTION May be built anywhere · PRIZE Hints only')
    expect(textOf(mine)).toContain(NEW_MARK)
    expect(isNewBlueprint(useItemsSeen.getState().seen, shrine)).toBe(false)
    expect(isNewBlueprint(useItemsSeen.getState().seen, cipher)).toBe(false)
    // OBTAINED: found, its maker named, and who left it there.
    await m.press(/^OBTAINED 1$/)
    const held = rowOf(m, cipher.rowKey)
    expect(textOf(held)).toMatch(/^Pocket CipherBLUEPRINT · by npub1/)
    expect(textOf(held)).toContain('left here by npub1')
    expect(textOf(held)).toContain('MATERIALS 1 known / 1 unknown · CONSTRUCTION Must be built in a specific h4 region · PRIZE Hints only')
    await m.press(/^✕$/)
    expect(useTerrain.getState().sheet).toBe(false)
    await m.unmount()
  })

  it('a design signed by you but made on another device (no arrangement here) is in MY DESIGNS, by you, once; one found signed by you too; someone else\'s stays in OBTAINED', async () => {
    // From the relays: yours, made elsewhere, so only what a finder sees (store/designsSync.ts).
    const elsewhere = { ...made('Snowman', SEEN_SINCE + 5), secret: undefined, published: true }
    // Your own design, taken in the world on this device: it was found, but it is yours.
    const taken = found('Santa Hat', SEEN_SINCE + 6, sk)
    const cipher = found('Pocket Cipher', SEEN_SINCE + 9, generateSecretKey())
    holdBlueprints([elsewhere, taken, cipher])
    const m = await mountItemsAndBag()
    await m.press(/^BLUEPRINTS · 3$/)
    expect(m.buttons(/^(TOOLS|MATERIALS|SHARDS|OBTAINED|MY DESIGNS|BUILT|ARCHIVED) \d+$/).map(textOf)).toEqual(['TOOLS 0', 'MATERIALS 0', 'SHARDS 1', 'OBTAINED 1', 'MY DESIGNS 2', 'BUILT 0'])
    await m.press(/^MY DESIGNS 2$/)
    expect(rows(m).map((r) => r.props['data-blueprint'])).toEqual([taken.rowKey, elsewhere.rowKey])
    for (const key of [taken.rowKey, elsewhere.rowKey]) expect(textOf(rowOf(m, key))).toContain('by you')
    // No arrangement on this device: the picture is what a finder sees, the Glowcore alone.
    expect(under(rowOf(m, elsewhere.rowKey), (n) => n.type === 'i')[0]!.props['data-shown']).toBe(1)
    await m.press(/^OBTAINED 1$/)
    expect(rows(m).map((r) => r.props['data-blueprint'])).toEqual([cipher.rowKey])
    await m.unmount()
  })

  it('one not looked at yet puts a dot on the bag\'s BLUEPRINTS, opens its list and stands first there; looked at, all is as before', async () => {
    const old = { ...found('Old One', SEEN_SINCE + 5, generateSecretKey()), rowKey: 'x/game:compiler' }, cipher = found('Pocket Cipher', SEEN_SINCE + 9, generateSecretKey())
    holdBlueprints([made('Sky Shrine', SEEN_SINCE + 5), old])
    useItemsSeen.getState().markKind('blueprints', [{ id: old.record.id, at: SEEN_SINCE + 6 }])
    holdBlueprints([made('Sky Shrine', SEEN_SINCE + 5), old, cipher])
    const m = await mountItemsAndBag()
    const dots = (): number => m.all().filter((h) => String(h.props.className ?? '').includes('terrain-sheet__tabdot')).length
    openBagOn('resources')
    await settled()
    expect(dots()).toBe(1)
    openBagOn('blueprints')
    await settled()
    // The tools stand first otherwise (gameCard.ts), as this one does.
    expect(rows(m).map((r) => r.props['data-blueprint'])).toEqual([cipher.rowKey, old.rowKey])
    expect(dots()).toBe(0)
    await m.unmount()
  })

  it('a tile opens the bag at that row, lit and picked, its buttons on the row: EXAMINE, PIN, CHEST and ARCHIVE, no DELETE; PLACE and EQUIP over the list', async () => {
    const cipher = found('Pocket Cipher', SEEN_SINCE + 9, generateSecretKey())
    holdBlueprints([made('Sky Shrine', SEEN_SINCE + 5), cipher])
    const m = await mountItemsAndBag()
    await press(tiles(grids(m)[2]!).find((t) => t.props['data-tile'] === cipher.rowKey)!)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState()).toMatchObject({ tab: 'blueprints', focus: null })
    expect(useBagOpen.getState().pick).toMatchObject({ tab: 'blueprints', key: cipher.rowKey })
    // No ACTIONS to open: the row's buttons are there already.
    expect(useOpenActions.getState().open).toBe(null)
    const row = rowOf(m, cipher.rowKey)
    expect(String(row.props.className)).toContain('held__row--focus')
    expect(String(row.props.className)).toContain('is-picked')
    const acts = under(row, (n) => n.props.role === 'group').map((g) => under(g, (n) => n.type === 'button').map(textOf))[0]
    expect(acts).toEqual(['EXAMINE', 'PIN', 'CHEST', 'ARCHIVE'])
    // No ACTIONS button over them.
    expect(under(row, (n) => n.type === 'button' && textOf(n) === 'ACTIONS')).toHaveLength(0)
    // The bag's line: EQUIP then PLACE, EQUIP never naming a slot.
    expect(m.buttons(/^EQUIP$/)).toHaveLength(1)
    expect(m.buttons(/^EQUIP \d$/)).toHaveLength(0)
    await m.press(/^PLACE$/)
    expect(useTerrain.getState().sheet).toBe(false)
    expect(useBagOpen.getState().returnTo).toMatchObject({ tab: 'blueprints' })
    openBagOn('blueprints', { focus: cipher.rowKey })
    await settled()
    await press(buttonIn(rowOf(m, cipher.rowKey), 'CHEST'))
    expect(placed).toEqual([[cipher.rowKey, 'here'], [cipher.rowKey, 'chest']])
    useBagOpen.setState({ returnTo: null })
    openBagOn('blueprints', { focus: cipher.rowKey })
    await settled()
    await press(buttonIn(rowOf(m, cipher.rowKey), 'EXAMINE'))
    expect(m.all().find((h) => h.props['aria-label'] === 'Examine blueprint Pocket Cipher')).toBeTruthy()
    await m.unmount()
  })

  it('on a phone the same buttons stand on the row, with no ACTIONS to open (owner, 2026-12-25)', async () => {
    onAPhone()
    const shrine = made('Sky Shrine', SEEN_SINCE + 5)
    holdBlueprints([shrine])
    const m = await openBlueprints()
    const groups = (): Host[] => under(rowOf(m, shrine.rowKey), (n) => n.props.role === 'group' && String(n.props['aria-label'] ?? '').startsWith('Actions for'))
    expect(under(rowOf(m, shrine.rowKey), (n) => n.type === 'button' && textOf(n) === 'ACTIONS')).toHaveLength(0)
    expect(groups().map((g) => under(g, (n) => n.type === 'button').map(textOf))).toEqual([['EXAMINE', 'PIN', 'CHEST', 'ARCHIVE']])
    // Each still does what it did: CHEST lines up a chest, ARCHIVE files it away.
    await press(buttonIn(rowOf(m, shrine.rowKey), 'CHEST'))
    expect(placed).toEqual([[shrine.rowKey, 'chest']])
    useBagOpen.setState({ returnTo: null })
    openBagOn('blueprints', { focus: null })
    await settled()
    await press(buttonIn(rowOf(m, shrine.rowKey), 'ARCHIVE'))
    expect(useBlueprints.getState().cards.find((c) => c.rowKey === shrine.rowKey)?.archived).toBeTruthy()
    await m.unmount()
  })

  it('a row tapped is picked for EQUIP and PLACE; tapped again, let go; opened for an empty slot, a tap equips into it and the bag stays open', async () => {
    const shrine = made('Sky Shrine', SEEN_SINCE + 5)
    holdBlueprints([shrine])
    const m = await openBlueprints()
    // No line of words, and no EQUIP or PLACE until a row is picked (owner, 2026-12-25: "i dont even want them to show unless they are available").
    expect(m.says('Tap a blueprint')).toBe(false)
    const live = (re: RegExp): boolean => m.buttons(re).some((b) => !b.props.disabled)
    expect(m.buttons(/^PLACE$|^EQUIP$/)).toHaveLength(0)
    expect(live(/^PLACE$/)).toBe(false)
    expect(live(/^EQUIP$/)).toBe(false)
    await tapRow(rowOf(m, shrine.rowKey))
    expect(live(/^PLACE$/)).toBe(true)
    expect(live(/^EQUIP$/)).toBe(true)
    expect(String(rowOf(m, shrine.rowKey).props.className)).toContain('is-picked')
    await tapRow(rowOf(m, shrine.rowKey))
    expect(m.buttons(/^PLACE$|^EQUIP$/)).toHaveLength(0)
    // For a slot: the line names it, and a tap equips with the hotbar's own entry.
    const toSlot = vi.fn(() => true)
    const was = useTerrain.getState().toSlot
    useTerrain.setState({ toSlot })
    try {
      useBagOpen.setState({ forSlot: true })
      await settled()
      expect(m.says('to equip it in slot')).toBe(false)
      await tapRow(rowOf(m, shrine.rowKey))
      expect(toSlot).toHaveBeenCalledWith({ kind: 'blueprint', id: shrine.rowKey, name: 'Sky Shrine' }, useTerrain.getState().inventory.slot)
      expect(useTerrain.getState().sheet).toBe(true)
      expect(useBagOpen.getState().lastFill).toBe('blueprints')
    } finally {
      useTerrain.setState({ toSlot: was })
    }
    await m.unmount()
  })

  it('MY DESIGNS shows every block; there is no SEE AS A FINDER, and EXAMINE opens on the finder view with the maker view to switch to', async () => {
    const shrine = made('Sky Shrine', SEEN_SINCE + 5)
    holdBlueprints([shrine])
    const m = await openBlueprints(shrine.rowKey)
    const model = (): Host => under(rowOf(m, shrine.rowKey), (n) => n.type === 'i')[0]!
    expect(model().props['data-shown']).toBe(2)
    expect(m.buttons(/SEE AS A FINDER/)).toHaveLength(0)
    expect(m.says('AS A FINDER')).toBe(false)
    await press(buttonIn(rowOf(m, shrine.rowKey), 'EXAMINE'))
    const sheet = m.all().find((h) => h.props['aria-label'] === 'Examine blueprint Sky Shrine')!
    expect(sheet.props['data-shown']).toBe(1)
    expect(sheet.props['data-maker-shown']).toBe(2)
    // No prize name was chosen to be shown, and the blueprint's title does not stand in for one.
    expect(sheet.props['data-prize-name']).toBeNull()
    expect(textOf(sheet)).toBe('by you')
    await m.unmount()
  })

  it('a found card examines as a finder only: no maker view to switch to', async () => {
    const cipher = found('Pocket Cipher', SEEN_SINCE + 9, generateSecretKey())
    holdBlueprints([cipher])
    const m = await openBlueprints(cipher.rowKey)
    await press(buttonIn(rowOf(m, cipher.rowKey), 'EXAMINE'))
    const sheet = m.all().find((h) => h.props['aria-label'] === 'Examine blueprint Pocket Cipher')!
    expect(sheet.props['data-maker-shown']).toBe(-1)
    await m.unmount()
  })

  it('ARCHIVE is never final on one tap: UNDO stands in the row\'s place and brings it straight back', async () => {
    const shrine = made('Sky Shrine', SEEN_SINCE + 5)
    const other = made('Low Gate', SEEN_SINCE + 4)
    holdBlueprints([shrine, other])
    const m = await openBlueprints(null)
    const list = (): string[] => m.all().filter((h) => h.type === 'li' && (h.props['data-blueprint'] !== undefined || h.props['data-undo'] !== undefined)).map((h) => (h.props['data-undo'] ? `undo:${String(h.props['data-undo'])}` : String(h.props['data-blueprint'])))
    expect(list()).toEqual([shrine.rowKey, other.rowKey])
    await press(buttonIn(rowOf(m, shrine.rowKey), 'ARCHIVE'))
    expect(useBlueprints.getState().cards.find((c) => c.rowKey === shrine.rowKey)!.archived).toBeTypeOf('number')
    // The line takes the row's place, above the row that was under it.
    expect(list()).toEqual([`undo:${shrine.rowKey}`, other.rowKey])
    expect(m.says('Sky Shrine is filed under ARCHIVED.')).toBe(true)
    await m.press(/^UNDO$/)
    expect(useBlueprints.getState().cards.find((c) => c.rowKey === shrine.rowKey)!.archived).toBeUndefined()
    expect(list()).toEqual([shrine.rowKey, other.rowKey])
    expect(m.buttons(/^UNDO$/)).toHaveLength(0)
    await m.unmount()
  })

  it('ARCHIVE files a card under ARCHIVED, where UNARCHIVE brings it back', async () => {
    const shrine = made('Sky Shrine', SEEN_SINCE + 5)
    holdBlueprints([shrine])
    const m = await openBlueprints(shrine.rowKey)
    await press(buttonIn(rowOf(m, shrine.rowKey), 'ARCHIVE'))
    expect(useBlueprints.getState().cards[0]!.archived).toBeTypeOf('number')
    expect(m.buttons(/^(TOOLS|MATERIALS|SHARDS|OBTAINED|MY DESIGNS|BUILT|ARCHIVED) \d+$/).map(textOf)).toEqual(['TOOLS 0', 'MATERIALS 0', 'SHARDS 0', 'OBTAINED 0', 'MY DESIGNS 0', 'BUILT 0', 'ARCHIVED 1'])
    expect(rows(m)).toHaveLength(0)
    expect(m.buttons(/^UNDO$/)).toHaveLength(1)
    expect(m.buttons(/^BLUEPRINTS · 0$/)).toHaveLength(1)
    await m.press(/^ARCHIVED 1$/)
    expect(textOf(rowOf(m, shrine.rowKey))).toContain('ARCHIVED')
    // DELETE only here, on the archived row (blueprintDelete.test.tsx has the rest of it).
    expect(m.buttons(/^DELETE$/)).toHaveLength(1)
    await press(buttonIn(rowOf(m, shrine.rowKey), 'UNARCHIVE'))
    expect(useBlueprints.getState().cards[0]!.archived).toBeUndefined()
    expect(m.buttons(/^MY DESIGNS 1$/)).toHaveLength(1)
    await m.unmount()
  })

  it('ARCHIVED emptied while shown falls back to MY DESIGNS; tapping MY DESIGNS keeps it, so the next ARCHIVE does not jump the list', async () => {
    const shrine = made('Sky Shrine', SEEN_SINCE + 5, { archived: SEEN_SINCE + 6 })
    const tower = made('Watchtower', SEEN_SINCE + 4)
    holdBlueprints([shrine, tower])
    const m = await openBlueprints()
    await m.press(/^ARCHIVED 1$/)
    await press(buttonIn(rowOf(m, shrine.rowKey), 'UNARCHIVE'))
    // ARCHIVED is gone: MY DESIGNS is lit, though the list kept is still ARCHIVED.
    const lit = (): string[] => m.buttons(/^(TOOLS|MATERIALS|SHARDS|OBTAINED|MY DESIGNS|BUILT|ARCHIVED) \d+$/).filter((b) => b.props['aria-selected'] === true).map(textOf)
    expect(lit()).toEqual(['MY DESIGNS 2'])
    expect(useBagOpen.getState().blueprintsList).toBe('archived')
    // Tapping the lit MY DESIGNS keeps it.
    await m.press(/^MY DESIGNS 2$/)
    expect(useBagOpen.getState().blueprintsList).toBe('mine')
    // The next ARCHIVE brings ARCHIVED back, and the list stays on MY DESIGNS.
    await press(buttonIn(rowOf(m, tower.rowKey), 'ARCHIVE'))
    expect(m.buttons(/^ARCHIVED 1$/)).toHaveLength(1)
    expect(lit()).toEqual(['MY DESIGNS 1'])
    await m.unmount()
  })

  it('BUILT lists the prizes waiting, each with TAKE, then the blueprints built and how often', async () => {
    const shrine = made('Sky Shrine', SEEN_SINCE + 5, { built: 2 })
    // Quarry Charge+, a ship and the Voidsiren are earned, not starter recipes.
    const plus: ToyRow = { ...toy('Quarry Charge+'), prize: { type: 'tool', tool: 'quarry-charge-plus', count: 7 } }
    const siren: ToyRow = { ...toy('Voidsiren'), prize: { type: 'tool', tool: 'voidsiren' } }, ship: ToyRow = { ...toy('Sailfin'), prize: { type: 'tool', tool: 'ship', ship: 'sailfin' } }
    const theirs: ToyRow = { ...toy('Lantern'), prize: { type: 'block', block: 5, count: 8 }, maker: me }
    holdBlueprints([shrine], [toy('Compiler'), plus, siren, ship, theirs])
    const m = await mountItemsAndBag()
    await m.press(/^BLUEPRINTS · 1$/)
    await m.press(/^BUILT 6$/)
    expect(m.says('WAITING TO BE TAKEN')).toBe(true)
    const prizes = rows(m).filter((r) => r.props['data-prize'] !== undefined), prize = prizes.find((r) => textOf(r).includes('Compiler'))!
    for (const name of ['Quarry Charge+', 'Voidsiren', 'Sailfin']) {
      const earned = textOf(prizes.find((r) => textOf(r).includes(name))!)
      expect(earned, name).not.toContain('recipe')
      expect(earned, name).not.toMatch(/\bby\b|·/)
      expect(earned, name).toContain('built ')
    }
    expect(textOf(prize)).toContain('Compiler')
    expect(textOf(prize)).toContain('by a starter recipe')
    // A prize drawn from a player's blueprint still names them.
    expect(textOf(prizes.find((r) => textOf(r).includes('Lantern'))!)).toMatch(/by .+· built /)
    expect(under(prize, (n) => n.type === 'button').map(textOf)).toEqual(['TAKE'])
    expect(m.says('YOU HAVE BUILT')).toBe(true)
    expect(textOf(rowOf(m, shrine.rowKey))).toContain('BUILT 2 TIMES')
    await m.unmount()
  })

  it('the game\'s Compiler blueprint wears the game\'s logo for its maker and the item mark, and is never placed: a plain line instead', async () => {
    const record = await compilerRecord({ iso: 'data:image/png;base64,AAAA' })
    const compiler: BlueprintCard = { rowKey: `${me}/${record.id}`, owner: me, lookup: COMPILER_LOOKUP, record: record as NostrEvent, source: 'game', prizeKind: 'tool', at: SEEN_SINCE + 30 }
    const shrine = made('Sky Shrine', SEEN_SINCE + 5, { prizeKind: 'sno' })
    holdBlueprints([compiler, shrine])
    const m = await openBlueprints(compiler.rowKey)
    const row = rowOf(m, compiler.rowKey)
    expect(textOf(row)).not.toContain('by ONOSENDAI')
    expect(under(row, (n) => n.type === 'img' && n.props.className === 'bp-gamemark').map((n) => n.props.alt)).toEqual(['ONOSENDAI'])
    expect(textOf(row)).toContain(GAME_NO_DEPLOY)
    const acts = under(row, (n) => n.props.role === 'group').map((g) => under(g, (n) => n.type === 'button').map(textOf))[0]
    expect(acts).toEqual(['EXAMINE', 'PIN', 'ARCHIVE'])
    expect(row.props['data-item']).toBe(true)
    expect(under(row, (n) => n.props.className === 'bp-item-tab')).toHaveLength(1)
    expect(String(under(row, (n) => String(n.props.className ?? '').split(' ').includes('chamfer'))[0]!.props.className)).toContain('bp-item')
    // ITEMS' own tile wears it too.
    const tile = tiles(grids(m)[2]!).find((t) => t.props['data-tile'] === compiler.rowKey)!
    expect(under(tile, (n) => n.props.className === 'bp-item-tab')).toHaveLength(1)
    // A shard prize does not.
    await m.press(/^MY DESIGNS 1$/)
    const mine = rowOf(m, shrine.rowKey)
    expect(mine.props['data-item']).toBeUndefined()
    expect(under(mine, (n) => n.props.className === 'bp-item-tab')).toHaveLength(0)
    await m.unmount()
  })

  it('the Missile blueprint\'s row says it needs the Swarm Pod (REQUIRES; owner, 2026-12-17), and its PRIZE counts MISSILE_COUNT; the Compiler\'s has no such row', async () => {
    const pic = 'data:image/png;base64,AAAA'
    const rec = await giftRecord(MISSILE_GIFT, { iso: pic, z: pic })
    const missile: BlueprintCard = { rowKey: `${me}/${rec.id}`, owner: me, lookup: MISSILE_GIFT.lookup, record: rec as NostrEvent, source: 'game', prizeKind: 'tool', at: SEEN_SINCE + 31 }
    const crec = await compilerRecord({ iso: pic })
    const compiler: BlueprintCard = { rowKey: `${me}/${crec.id}`, owner: me, lookup: COMPILER_LOOKUP, record: crec as NostrEvent, source: 'game', prizeKind: 'tool', at: SEEN_SINCE + 30 }
    holdBlueprints([missile, compiler])
    const m = await openBlueprints(missile.rowKey)
    const sets = (key: string): string[] => under(rowOf(m, key), (n) => n.props.className === 'bp-items__set').map(textOf).map((t) => t.replace(/^ · /, ''))
    expect(sets(missile.rowKey).at(-1)).toBe('REQUIRES The Swarm Pod')
    expect(sets(missile.rowKey)).toContain(`PRIZE ${MISSILE_COUNT} Missiles`)
    expect(sets(compiler.rowKey).some((s) => s.startsWith('REQUIRES'))).toBe(false)
    await m.unmount()
  })

  it('an empty OBTAINED says where blueprints are found', async () => {
    holdBlueprints([])
    const m = await openBlueprints(null)
    await m.press(/^OBTAINED 0$/)
    expect(m.says(NO_HELD)).toBe(true)
    await m.unmount()
  })
})

describe('a card\'s words', () => {
  it('reads its three settings in one short line, as a finder sees it', () => {
    const v = cardViews(made('Sky Shrine', SEEN_SINCE + 5))!
    expect(v.full?.revealed.size).toBe(2)
    expect(settingsLine(v)).toBe('MATERIALS 1 known / 1 unknown · CONSTRUCTION May be built anywhere · PRIZE Hints only')
    expect(cardViews(found('Pocket Cipher', SEEN_SINCE, generateSecretKey()))!.full).toBeNull()
  })
})

describe('tool blueprints first (owner, 2026-12-17: "tool blueprints should be prioritized over all others")', () => {
  /** A tool blueprint as the game grants it: its record's id is its card id. */
  async function tool(i: number, held: number, extra: Partial<BlueprintCard> = {}): Promise<BlueprintCard> {
    const g = GAME_GIFTS[i]!
    const rec = await giftRecord(g, {})
    return { rowKey: `${me}/${rec.id}`, owner: me, lookup: g.lookup, record: rec as NostrEvent, source: 'game', prizeKind: 'tool', at: held, ...extra }
  }
  const listedKeys = (m: { all: () => Host[] }): string[] => rows(m).map((r) => r.props['data-blueprint']).filter((k): k is string => typeof k === 'string')

  it('OBTAINED, BUILT and ARCHIVED list the tools first, Compiler, Quarry Charge, Beacon Flare, Swarm Pod, Missile, then the rest newest first', async () => {
    const maker = generateSecretKey()
    // Granted in a jumble, and found blueprints newer than every tool.
    const missile = await tool(4, SEEN_SINCE + 1, { built: 1 })
    const pod = await tool(3, SEEN_SINCE + 9)
    const compiler = await tool(0, SEEN_SINCE + 2, { built: 3 })
    const flare = await tool(2, SEEN_SINCE + 5, { archived: SEEN_SINCE + 60 })
    const quarry = await tool(1, SEEN_SINCE + 3)
    const older = found('Older Find', SEEN_SINCE + 20, maker, undefined, { built: 1 })
    const newer = found('Newer Find', SEEN_SINCE + 40, maker, undefined, { built: 1 })
    const filed = found('Filed Find', SEEN_SINCE + 50, maker, undefined, { archived: SEEN_SINCE + 61 })
    const shrine = made('Sky Shrine', SEEN_SINCE + 70)
    holdBlueprints([older, missile, newer, pod, filed, compiler, shrine, flare, quarry])
    const m = await openBlueprints()
    await m.press(/^OBTAINED 6$/)
    expect(listedKeys(m)).toEqual([compiler, quarry, pod, missile, newer, older].map((c) => c.rowKey))
    await m.press(/^BUILT 4$/)
    expect(listedKeys(m)).toEqual([compiler, missile, newer, older].map((c) => c.rowKey))
    await m.press(/^ARCHIVED 2$/)
    expect(listedKeys(m)).toEqual([flare, filed].map((c) => c.rowKey))
    // MY DESIGNS is yours alone, newest first as before.
    await m.press(/^MY DESIGNS 1$/)
    expect(listedKeys(m)).toEqual([shrine.rowKey])
    // ITEMS' grid is your newest blueprints, as its label says: newest first, the tools among them by date.
    expect(tiles(grids(m)[2]!).map((t) => t.props['data-tile'])).toEqual([shrine, newer, older, pod, quarry].map((c) => c.rowKey))
    await m.unmount()
  })

  it('among the others nothing moves: two found and one made keep their order, newest first', async () => {
    const maker = generateSecretKey()
    const a = found('A', SEEN_SINCE + 1, maker)
    const b = found('B', SEEN_SINCE + 3, maker)
    const pod = await tool(3, SEEN_SINCE + 2)
    holdBlueprints([a, b, pod])
    const m = await openBlueprints()
    await m.press(/^OBTAINED 3$/)
    expect(listedKeys(m)).toEqual([pod, b, a].map((c) => c.rowKey))
    await m.unmount()
  })
})

describe('TOOLS, MATERIALS and SHARDS: the obtained by what they make (owner, 2026-12-23)', () => {
  type Gift = (typeof GAME_GIFTS)[number]
  async function game(g: Gift, held: number, extra: Partial<BlueprintCard> = {}): Promise<BlueprintCard> {
    const rec = await giftRecord(g, {})
    return { rowKey: `${me}/${rec.id}`, owner: me, lookup: g.lookup, record: rec as NostrEvent, source: 'game', prizeKind: g.prize.type as BlueprintCard['prizeKind'], at: held, ...extra }
  }
  /** A player's blueprint you found, its prize shown as `reveal` says. */
  function theirs(title: string, held: number, reveal: PrizeReveal): BlueprintCard {
    const prize: Sheet['prize'] = reveal === 'hidden' ? { reveal } : reveal === 'description' ? { reveal, text: 'A Compiler, honest.' } : { reveal, views: { iso: 'data:image/png;base64,AAAA' } }
    const sheet: Sheet = { ...sheetShape(ARR, (i) => i === 1), lock: 'standard', prize }
    const rec = finalizeEvent(recordTemplate({ lookup: (held + 5000).toString(16).padStart(64, '0'), sheet, sealed: 'AAAA', title, createdAt: SEEN_SINCE }), generateSecretKey()) as NostrEvent
    return { rowKey: `${me}/${rec.id}`, owner: me, lookup: rec.tags[0]![1]!, record: rec, source: 'found', at: held }
  }
  const keys = (m: { all: () => Host[] }): unknown[] => rows(m).map((r) => r.props['data-blueprint'])
  const lit = (m: { buttons: (re: RegExp) => Host[] }): string[] => m.buttons(/^(TOOLS|MATERIALS|SHARDS|OBTAINED|MY DESIGNS|BUILT) \d+$/).filter((b) => b.props['aria-selected'] === true).map(textOf)
  /** Everything seen already, so nothing is NEW. */
  const OLD = SEEN_SINCE - 500

  it('the game\'s own are tools and materials, every one of them; every player\'s is a shard\'s, whatever its prize shows or its title says', async () => {
    const mats = new Set(MATERIAL_GIFTS.map((g) => g.cardId))
    for (const g of [...GAME_GIFTS, ...SHIP_GIFTS, ...SALVAGE_GIFTS, ...MATERIAL_GIFTS]) expect(makesOf(await game(g, 1)), g.cardId).toBe(mats.has(g.cardId) ? 'materials' : SHIP_GIFTS.includes(g) ? 'vehicles' : 'tools')
    for (const reveal of ['hidden', 'description', 'silhouette', 'render'] as const) {
      const card = theirs('The Compiler', 1, reveal)
      expect(cardViews(card), reveal).not.toBeNull()
      expect(makesOf(card), reveal).toBe('shards')
      // A kind written on a player's card moves it nowhere.
      expect(makesOf({ ...card, prizeKind: 'tool' } as BlueprintCard), reveal).toBe('shards')
    }
  })

  it('a game card this version does not know stands in OBTAINED alone', async () => {
    const known = await game(GAME_GIFTS[0]!, OLD)
    const later: BlueprintCard = { ...known, rowKey: `${me}/game:later`, record: { ...known.record, id: 'game:later' } }
    expect(makesOf(later)).toBeNull()
    holdBlueprints([later])
    const m = await openBlueprints()
    expect(m.buttons(/ \d+$/).map(textOf)).toEqual(expect.arrayContaining(['TOOLS 0', 'MATERIALS 0', 'SHARDS 0', 'OBTAINED 1', 'MY DESIGNS 0']))
    // Nothing else to show: it opens where the card is.
    expect(lit(m)).toEqual(['OBTAINED 1'])
    await m.unmount()
  })

  it('each tab lists its own, OBTAINED all of them, your own design only in MY DESIGNS; TOOLS opens first', async () => {
    const compiler = await game(GAME_GIFTS[0]!, OLD + 1)
    const coil = await game(MATERIAL_GIFTS[4]!, OLD + 2)
    const cipher = theirs('Pocket Cipher', OLD + 3, 'hidden')
    const arch = theirs('Old Arch', OLD + 4, 'render')
    const shrine = made('Sky Shrine', OLD + 5)
    holdBlueprints([compiler, coil, cipher, arch, shrine])
    const m = await openBlueprints()
    expect(lit(m)).toEqual(['TOOLS 1'])
    expect(keys(m)).toEqual([compiler.rowKey])
    for (const [tab, held] of [[/^MATERIALS 1$/, [coil]], [/^SHARDS 2$/, [arch, cipher]], [/^OBTAINED 4$/, [compiler, arch, cipher, coil]], [/^MY DESIGNS 1$/, [shrine]]] as const) {
      await m.press(tab)
      expect(keys(m), String(tab)).toEqual(held.map((c) => c.rowKey))
    }
    await m.press(/^BUILT 0$/)
    expect(keys(m)).toEqual([])
    await m.unmount()
  })

  it('VEHICLES (owner, 2026-12-29), after TOOLS: every ship\'s blueprint, a found card whose lookup is a hidden vehicle recipe among them, the same row as before', async () => {
    const { setHiddenRecipesForTest } = await import('../../lib/blueprint/hiddenRecipes')
    const compiler = await game(GAME_GIFTS[0]!, OLD + 1)
    const ships = await Promise.all(SHIP_GIFTS.map((g, i) => game(g, OLD + 2 + i)))
    const wreck = theirs('An old hull', OLD + 9, 'hidden')
    const cipher = theirs('Pocket Cipher', OLD + 10, 'hidden')
    // A hidden recipe that yields a vehicle (as the Skiff's does; its real lookup is not needed here).
    setHiddenRecipesForTest([{ title: 'A ship', prizes: { [wreck.lookup]: { type: 'tool', tool: 'ship', ship: 'skiff' } } }])
    try {
      expect(makesOf(wreck)).toBe('vehicles')
      expect(makesOf(cipher)).toBe('shards')
      holdBlueprints([compiler, ...ships, wreck, cipher])
      const m = await openBlueprints()
      const tabs = m.buttons(/^(TOOLS|VEHICLES|MATERIALS|SHARDS|OBTAINED|MY DESIGNS|BUILT) \d+$/).map(textOf)
      expect(tabs.slice(0, 4)).toEqual(['TOOLS 1', 'VEHICLES ' + (ships.length + 1), 'MATERIALS 0', 'SHARDS 1'])
      await m.press(/^VEHICLES \d+$/)
      expect(new Set(keys(m))).toEqual(new Set([...ships, wreck].map((c) => c.rowKey)))
      // The found card's row is the one it had in SHARDS before: its own title and nothing of a recipe.
      expect(textOf(rowOf(m, wreck.rowKey))).toContain('An old hull')
      await m.unmount()
    } finally { setHiddenRecipesForTest() }
  })

  it('a tile or a NEW BLUEPRINT chip opens the tab its card is in, a design just made MY DESIGNS, and a placement comes back to the one picked', async () => {
    const compiler = await game(GAME_GIFTS[0]!, OLD + 1)
    const coil = await game(MATERIAL_GIFTS[4]!, OLD + 2)
    const cipher = theirs('Pocket Cipher', OLD + 3, 'hidden')
    const shrine = made('Sky Shrine', OLD + 5)
    holdBlueprints([compiler, coil, cipher, shrine])
    for (const [card, tab] of [[compiler, 'TOOLS 1'], [coil, 'MATERIALS 1'], [cipher, 'SHARDS 1'], [shrine, 'MY DESIGNS 1']] as const) {
      const m = await openBlueprints(card.rowKey)
      expect(lit(m)).toEqual([tab])
      expect(String(rowOf(m, card.rowKey).props.className)).toContain('held__row--focus')
      await m.unmount()
      shutBag()
    }
    // PLACE from there, and the bag again as it was: the same tab, the same row picked.
    const m = await openBlueprints(cipher.rowKey)
    await m.press(/^PLACE$/)
    const view = useBagOpen.getState().returnTo!
    shutBag()
    restoreView(view)
    useTerrain.getState().setSheet(true)
    await settled()
    expect(lit(m)).toEqual(['SHARDS 1'])
    expect(String(rowOf(m, cipher.rowKey).props.className)).toContain('is-picked')
    await m.unmount()
    shutBag()
    // A design just made is NEW: its tab, before anything else NEW.
    holdBlueprints([await game(GAME_GIFTS[1]!, SEEN_SINCE + 8), made('Just Made', SEEN_SINCE + 9)])
    const n = await openBlueprints()
    expect(lit(n)).toEqual(['MY DESIGNS 1'])
    await n.unmount()
  })

  it('ARCHIVED stands off the row of tabs; emptied, the bag shows the tab its last card went back to', async () => {
    const compiler = await game(GAME_GIFTS[0]!, OLD + 1)
    const cipher = theirs('Pocket Cipher', OLD + 3, 'hidden')
    holdBlueprints([compiler, { ...cipher, archived: OLD + 9 }])
    const m = await openBlueprints()
    const row = m.all().find((h) => h.props['aria-label'] === 'Blueprints to show')!
    expect(under(row, (n) => n.type === 'button').map(textOf)).toEqual(['TOOLS 1', 'VEHICLES 0', 'MATERIALS 0', 'SHARDS 0', 'OBTAINED 1', 'MY DESIGNS 0', 'BUILT 0'])
    await m.press(/^ARCHIVED 1$/)
    expect(keys(m)).toEqual([cipher.rowKey])
    await press(buttonIn(rowOf(m, cipher.rowKey), 'UNARCHIVE'))
    expect(lit(m)).toEqual(['SHARDS 1'])
    await m.unmount()
  })
})
