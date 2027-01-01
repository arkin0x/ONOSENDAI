/**
 * blueprintDelete.test.tsx: DELETE for archived blueprints (owner,
 * 2026-12-03: "a proper way to delete a blueprint out of the archive";
 * 2026-12-05: "i still cant delete blueprints after they are archived").
 * DELETE is red and only on an ARCHIVED row, checked again at each step; its
 * confirmation names the blueprint and says what is lost, and only DELETE
 * FOREVER removes it. UNDO stands in the row's place for six seconds and puts
 * back exactly what was there. The card's row becomes a tombstone for this
 * identity alone (blueprintDb.ts CardTombstone), so it stays gone after a
 * reload; a hotbar slot pointing at it empties; MINING and every other
 * identity's cards are untouched; the game's own cards are never deleted.
 * Local only: nothing is published. Mounted with no DOM; the canvas model,
 * the sheet and the confirmation are stand-ins.
 */
import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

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
const published = vi.hoisted(() => [] as unknown[])
vi.mock('../../lib/relay', () => ({
  onAuthChange: () => () => {},
  onCanonicalSignIn: () => () => {},
  signInFailed: () => false,
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryEach: vi.fn(async () => []),
  publishMany: vi.fn(async (_r: unknown, ev: unknown) => { published.push(ev); return { ok: true } }),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../blueprint/BlueprintModel', async () => {
  const { createElement } = await import('react')
  return { BlueprintModel: ({ label }: { label?: string }) => createElement('i', { 'data-model': label ?? '' }) }
})
vi.mock('../blueprint/ExamineSheet', async (importOriginal) => {
  const { createElement } = await import('react')
  return {
    ...(await importOriginal<typeof import('../blueprint/ExamineSheet')>()),
    ExamineSheet: ({ bp }: { bp: { name: string } }) => createElement('div', { role: 'dialog', 'aria-label': `Examine blueprint ${bp.name}` }),
  }
})
// The confirmation drawn in place: its title, its words and its buttons (the real one portals, with the shared ModalClose).
vi.mock('../ConfirmModal', async () => {
  const { createElement: h } = await import('react')
  return {
    ConfirmModal: (p: { title: string; body: unknown; confirmLabel: string; cancelLabel?: string; danger?: boolean; onConfirm: () => void; onCancel: () => void }) =>
      h('div', { className: `confirm ${p.danger ? 'confirm--danger' : ''}`, role: 'alertdialog' },
        h('h3', null, p.title), h('p', { className: 'confirm__body' }, p.body as string),
        h('button', { onClick: p.onCancel }, p.cancelLabel ?? 'CANCEL'), h('button', { onClick: p.onConfirm }, p.confirmLabel)),
  }
})

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import { openBlueprintDb, readCards, readTombstones, writeCards, type BlueprintCard } from '../../lib/blueprint/blueprintDb'
import { recordTemplate, sheetShape, type Arrangement, type Sheet } from '../../lib/blueprint/format'
import { makerSecret } from '../../lib/blueprint/make'
import { COMPILER_LOOKUP, compilerRecord } from '../../lib/blueprint/gameBlueprint'
import { SEEN_SINCE } from '../../lib/itemsSeen'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import type { HeldEntry } from '../../lib/terrain/hotbarSlots'
import { totalsOf } from '../../lib/miningRecord'
import { settled, textOf, type Host } from '../../test/elementRoot'
import { GAME_NOT_DELETED, NOT_ARCHIVED, NOT_HELD, useBlueprints } from '../../store/useBlueprints'
import { useCyberspace } from '../../store/useCyberspace'
import { fromYours } from '../../test/standAt'
import { useInventory } from '../../store/useInventory'
import { itemsSeenList, useItemsSeen } from '../../store/useItemsSeen'
import { miningRecordFor, resetMiningStats, setMiningDeps } from '../../store/miningStats'
import { useShards } from '../../store/useShards'
import { setTerrainSession, syncTerrain, terrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useOpenActions } from '../InventoryPanel'
import { UNDO_MS, blueprintDeleteWarning } from '../blueprint/BlueprintsModal'
import { mountItemsAndBag, shutBag } from '../../test/bagMount'
import { openBagOn } from '../../terrain/openBag'

const B = () => useBlueprints.getState()
const ARR: Arrangement = { size: [2, 1, 1], cells: Uint16Array.from([1, 42]) }

let me = ''
let sk: Uint8Array = new Uint8Array()
let was = useCyberspace.getState().identity
const wasSession = terrainSession

function record(title: string, signer: Uint8Array, lookup: string): NostrEvent {
  const sheet: Sheet = { ...sheetShape(ARR, (i) => i === 1), lock: 'standard', prize: { reveal: 'silhouette', views: { iso: 'data:image/png;base64,AAAA' } } }
  return finalizeEvent(recordTemplate({ lookup, sheet, sealed: 'AAAA', title, createdAt: SEEN_SINCE }), signer) as NostrEvent
}
function made(title: string, held: number, extra: Partial<BlueprintCard> = {}, owner = me): BlueprintCard {
  const rec = record(title, sk, held.toString(16).padStart(64, '0'))
  return { rowKey: `${owner}/${rec.id}`, owner, lookup: rec.tags[0]![1]!, record: rec, source: 'made', at: held, secret: makerSecret(ARR, new Uint8Array(32)), prizeKind: 'sno', ...extra }
}
function found(title: string, held: number, extra: Partial<BlueprintCard> = {}): BlueprintCard {
  const rec = record(title, generateSecretKey(), (held + 1000).toString(16).padStart(64, '0'))
  return { rowKey: `${me}/${rec.id}`, owner: me, lookup: rec.tags[0]![1]!, record: rec, source: 'found', at: held, ...extra }
}
const ARCHIVED_AT = SEEN_SINCE + 20

function hold(cards: BlueprintCard[]): void {
  useBlueprints.setState({ owner: me, cards, gone: new Map(), toys: [], fresh: new Set() })
}

/** A field for `owner` with its saved hotbar read, `entry` in slot `at` (2 unless given) and slot 0 chosen. */
function hotbarWith(owner: string, entry: HeldEntry | null, at = 2): void {
  setTerrainSession({ owner, plane: 0, kept: 'ready', db: null, pending: new Map(), ready: Promise.resolve(), world: { origin: { x: 0n, y: 0n, z: 0n } } } as unknown as TerrainSession)
  const held = new Array<HeldEntry | null>(9).fill(null)
  held[at] = entry
  useTerrain.setState({ inventory: { ...emptyInventory(), hotbar: new Array(9).fill(0), held, slot: 0 } })
}

function under(h: Host, pick: (n: Host) => boolean): Host[] {
  const out: Host[] = []
  const walk = (n: Host | string): void => { if (typeof n === 'string') return; if (pick(n)) out.push(n); n.children.forEach(walk) }
  walk(h)
  return out
}
type M = Awaited<ReturnType<typeof mountItemsAndBag>>
const rowOf = (m: M, key: string): Host | undefined => m.all().find((h) => h.type === 'li' && h.props['data-blueprint'] === key)
const buttonsIn = (h: Host): string[] => under(h, (n) => n.type === 'button').map(textOf)
const buttonIn = (h: Host, words: string): Host => under(h, (n) => n.type === 'button' && textOf(n) === words)[0]!
const press = async (h: Host): Promise<void> => { (h.props.onClick as () => void)(); await settled() }
const confirm = (m: M): Host | undefined => m.all().find((h) => h.props.role === 'alertdialog')
const list = (m: M): string[] => m.all().filter((h) => h.type === 'li' && (h.props['data-blueprint'] !== undefined || h.props['data-undo'] !== undefined))
  .map((h) => (h.props['data-undo'] ? `undo:${String(h.props['data-undo'])}` : String(h.props['data-blueprint'])))

async function openArchived(): Promise<M> {
  const m = await mountItemsAndBag()
  openBagOn('blueprints', { focus: null })
  await settled()
  await m.press(/^ARCHIVED \d+$/)
  return m
}

/** The database the store keeps, read directly. */
async function stored(owner: string): Promise<{ cards: string[]; tombs: string[] }> {
  const d = await openBlueprintDb()
  try {
    return { cards: (await readCards(d, owner)).map((c) => c.rowKey), tombs: (await readTombstones(d, owner)).map((t) => t.rowKey) }
  } finally { d.close() }
}
async function waitFor(ok: () => Promise<boolean> | boolean): Promise<void> {
  for (let i = 0; i < 200 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 2))
}

const miningStore = new Map<string, string>()
beforeAll(() => {
  setMiningDeps({
    self: () => useCyberspace.getState().identity.pubkey,
    live: () => false,
    storage: { getItem: (k) => miningStore.get(k) ?? null, setItem: (k, v) => { miningStore.set(k, v) }, removeItem: (k) => { miningStore.delete(k) } },
    prefs: null,
  })
})
afterAll(() => { setMiningDeps(null) })

beforeEach(async () => {
  was = useCyberspace.getState().identity
  sk = generateSecretKey()
  me = getPublicKey(sk)
  published.length = 0
  miningStore.clear()
  resetMiningStats()
  useCyberspace.setState({ identity: { ...was, pubkey: me }, live: false })
  // The new identity makes the store follow it: a field is made and read in the background (store/useTerrain.ts follow ->
  // syncTerrain). Let it finish before the tests lay down their own, or it lands mid-test and replaces the field and hotbar
  // they set (the "still loading" test failed about half the time on exactly that).
  await syncTerrain()
  await settled()
  useShards.setState({ mine: [], discovered: {}, deleted: {} })
  useInventory.setState({ owner: me, items: {}, storage: 'memory' })
  setTerrainSession(null)
  shutBag()
  await itemsSeenList.setOwner(me)
  for (let i = 0; i < 200 && !(useItemsSeen.getState().ready && useItemsSeen.getState().owner === me); i++) await new Promise((r) => setTimeout(r, 1))
})
afterEach(() => {
  vi.useRealTimers()
  shutBag()
  useOpenActions.setState({ open: null })
  useBlueprints.setState({ cards: [], gone: new Map(), toys: [] })
  setTerrainSession(wasSession)
  useCyberspace.setState({ identity: was })
  delete (globalThis as { matchMedia?: unknown }).matchMedia
})

describe('DELETE is only on an archived row, and refused when the row is not archived', () => {
  it('MY DESIGNS, OBTAINED and BUILT rows have no DELETE; an archived row has EXAMINE, UNARCHIVE and a red DELETE', async () => {
    const shrine = made('Sky Shrine', SEEN_SINCE + 5, { built: 1 })
    const filed = made('Low Gate', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    hold([shrine, filed])
    const m = await mountItemsAndBag()
    openBagOn('blueprints', { focus: null })
    await settled()
    expect(m.buttons(/^DELETE/)).toHaveLength(0)
    await m.press(/^BUILT \d+$/)
    expect(m.buttons(/^DELETE/)).toHaveLength(0)
    await m.press(/^ARCHIVED 1$/)
    const row = rowOf(m, filed.rowKey)!
    expect(buttonsIn(row)).toEqual(['EXAMINE', 'UNARCHIVE', 'DELETE'])
    expect(String(buttonIn(row, 'DELETE').props.className)).toContain('saved-act--remove')
    await m.unmount()
  })

  it('on a phone DELETE stands on the row with EXAMINE and UNARCHIVE, no ACTIONS to open (owner, 2026-12-25)', async () => {
    ;(globalThis as { matchMedia?: unknown }).matchMedia = (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} })
    const filed = made('Low Gate', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    hold([filed])
    const m = await openArchived()
    expect(buttonsIn(rowOf(m, filed.rowKey)!)).toEqual(['EXAMINE', 'UNARCHIVE', 'DELETE'])
    const group = under(rowOf(m, filed.rowKey)!, (n) => n.props.role === 'group')[0]!
    expect(buttonsIn(group)).toEqual(['EXAMINE', 'UNARCHIVE', 'DELETE'])
    await press(buttonIn(group, 'DELETE'))
    expect(confirm(m)).toBeTruthy()
    await m.unmount()
  })

  it('the store refuses a card that is not archived, and the row refuses at DELETE FOREVER when it was unarchived meanwhile', async () => {
    const shrine = made('Sky Shrine', SEEN_SINCE + 5)
    const filed = made('Low Gate', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    hold([shrine, filed])
    expect(B().remove(shrine.rowKey)).toEqual({ refused: NOT_ARCHIVED })
    expect(B().cards).toHaveLength(2)
    const m = await openArchived()
    await press(buttonIn(rowOf(m, filed.rowKey)!, 'DELETE'))
    expect(confirm(m)).toBeTruthy()
    // Unarchived somewhere else while the confirmation is up (the row then leaves ARCHIVED; its DELETE FOREVER, pressed late, asks the store again).
    const go = buttonIn(confirm(m)!, 'DELETE FOREVER')
    B().archive(filed.rowKey, false)
    await settled()
    await press(go)
    expect(B().cards.map((c) => c.rowKey).sort()).toEqual([shrine.rowKey, filed.rowKey].sort())
    expect(B().gone.size).toBe(0)
    await m.unmount()
  })

  it('a card unarchived before DELETE is pressed is refused with the reason, and no confirmation opens', async () => {
    const filed = made('Low Gate', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    const other = made('Old Arch', SEEN_SINCE + 3, { archived: ARCHIVED_AT })
    hold([filed, other])
    const m = await openArchived()
    const del = buttonIn(rowOf(m, filed.rowKey)!, 'DELETE')
    useBlueprints.setState({ cards: B().cards.map((c) => (c.rowKey === filed.rowKey ? { ...c, archived: undefined } : c)) })
    ;(del.props.onClick as () => void)()
    await settled()
    expect(confirm(m)).toBeUndefined()
    expect(B().cards).toHaveLength(2)
    await m.unmount()
  })
})

describe('the game\'s own cards are never deleted', () => {
  it('an archived game card has no DELETE: its row says why in plain words, and the store refuses it', async () => {
    const rec = await compilerRecord({ iso: 'data:image/png;base64,AAAA' })
    const compiler: BlueprintCard = { rowKey: `${me}/${rec.id}`, owner: me, lookup: COMPILER_LOOKUP, record: rec as NostrEvent, source: 'game', prizeKind: 'tool', at: SEEN_SINCE + 30, archived: ARCHIVED_AT }
    hold([compiler])
    const m = await openArchived()
    const row = rowOf(m, compiler.rowKey)!
    expect(buttonsIn(row)).toEqual(['EXAMINE', 'UNARCHIVE'])
    expect(textOf(row)).toContain(GAME_NOT_DELETED)
    expect(GAME_NOT_DELETED).toBe("Everyone has this one, so it can't be deleted. It would only come back.")
    expect(B().remove(compiler.rowKey)).toEqual({ refused: GAME_NOT_DELETED })
    expect(B().cards).toHaveLength(1)
    await m.unmount()
  })
})

describe('the confirmation names the blueprint and says what is lost', () => {
  it('your own (MY DESIGNS), made in LOCAL: its arrangement and key go, copies in the world stay, this is the only copy', async () => {
    const filed = made('Watchtower', SEEN_SINCE + 4, { archived: ARCHIVED_AT, published: false })
    hold([filed])
    const m = await openArchived()
    await press(buttonIn(rowOf(m, filed.rowKey)!, 'DELETE'))
    const c = confirm(m)!
    expect(String(c.props.className)).toContain('confirm--danger')
    expect(textOf(under(c, (n) => n.type === 'h3')[0]!)).toBe('Delete “Watchtower”?')
    const body = textOf(under(c, (n) => n.type === 'p')[0]!)
    expect(body).toBe(blueprintDeleteWarning({ source: 'made', published: false, secret: filed.secret }))
    expect(body).toBe('It leaves your blueprints on this device, with its whole arrangement and its key. Copies you placed in the world stay where they are, and everyone who took one keeps theirs. It was never published, so this is the only copy. You can only place it again if you find a copy of it in the world.')
    expect(buttonsIn(c)).toEqual(['CANCEL', 'DELETE FOREVER'])
    expect(body).not.toContain('—')
    // CANCEL keeps it.
    await press(buttonIn(c, 'CANCEL'))
    expect(confirm(m)).toBeUndefined()
    expect(B().cards).toHaveLength(1)
    await m.unmount()
  })

  it('your own, published: its record stays on the relays; sealed before this was kept: says so only if it was published', () => {
    const SECRET = makerSecret(ARR, new Uint8Array(32))
    expect(blueprintDeleteWarning({ source: 'made', published: true, secret: SECRET })).toBe('It leaves your blueprints on this device, with its whole arrangement and its key. Copies you placed in the world stay where they are, and everyone who took one keeps theirs. Its record stays on the relays, so it can still be built. You can only place it again if you find a copy of it in the world.')
    expect(blueprintDeleteWarning({ source: 'made', secret: SECRET })).toContain('If its record was published, it stays on the relays, so it can still be built.')
    expect(blueprintDeleteWarning({ source: 'found', published: true })).not.toContain('relays')
    // Yours, made on another device, its arrangement not on this one: that device keeps it.
    expect(blueprintDeleteWarning({ source: 'made', published: true })).toBe('It leaves your blueprints on this device. Its whole arrangement and its key stay on the device you made it on. Its record stays on the relays, so it can still be built.')
  })

  it('SEAL keeps on the card whether its record went to the relays', () => {
    hold([])
    const card = B().addMade({ lookup: 'cd'.repeat(32), record: record('Sealed', sk, 'cd'.repeat(32)), secret: { cells: '', key: '00'.repeat(32), size: [2, 1, 1] }, prizeKind: 'sno' })
    expect(card.published).toBeUndefined()
    B().markPublished(card.rowKey, true)
    expect(B().cards[0]!.published).toBe(true)
    B().markPublished(card.rowKey, false)
    expect(B().cards[0]!.published).toBe(false)
  })

  it('a found one (OBTAINED): copies in the world stay, so it can be found and taken again', async () => {
    const filed = found('Pocket Cipher', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    hold([filed])
    const m = await openArchived()
    await press(buttonIn(rowOf(m, filed.rowKey)!, 'DELETE'))
    const c = confirm(m)!
    expect(textOf(under(c, (n) => n.type === 'h3')[0]!)).toBe('Delete “Pocket Cipher”?')
    expect(textOf(under(c, (n) => n.type === 'p')[0]!)).toBe('It leaves your blueprints on this device. Copies in the world stay where they are, so you can find it and take it again.')
    expect(buttonsIn(c)).toEqual(['CANCEL', 'DELETE FOREVER'])
    await m.unmount()
  })
})

describe('DELETE FOREVER', () => {
  it('removes the row, keeps a tombstone for this identity, and publishes nothing', async () => {
    const filed = made('Watchtower', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    const other = made('Low Gate', SEEN_SINCE + 3, { archived: ARCHIVED_AT })
    hold([filed, other])
    const d = await openBlueprintDb()
    await writeCards(d, [filed, other])
    d.close()
    const m = await openArchived()
    expect(list(m)).toEqual([filed.rowKey, other.rowKey])
    await press(buttonIn(rowOf(m, filed.rowKey)!, 'DELETE'))
    await press(buttonIn(confirm(m)!, 'DELETE FOREVER'))
    expect(confirm(m)).toBeUndefined()
    expect(B().cards.map((c) => c.rowKey)).toEqual([other.rowKey])
    expect(B().gone.get(filed.rowKey)).toMatchObject({ rowKey: filed.rowKey, owner: me, id: filed.record.id })
    // The UNDO line in the row's place.
    expect(list(m)).toEqual([`undo:${filed.rowKey}`, other.rowKey])
    expect(m.says('Watchtower is deleted.')).toBe(true)
    await waitFor(async () => (await stored(me)).tombs.length === 1)
    expect(await stored(me)).toEqual({ cards: [other.rowKey], tombs: [filed.rowKey] })
    expect(published).toHaveLength(0)
    await m.unmount()
  })

  it('the last archived card: ARCHIVED stays while its UNDO line stands, then goes with it after the six seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const filed = made('Watchtower', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    hold([filed, made('Sky Shrine', SEEN_SINCE + 5)])
    const m = await openArchived()
    await press(buttonIn(rowOf(m, filed.rowKey)!, 'DELETE'))
    await press(buttonIn(confirm(m)!, 'DELETE FOREVER'))
    expect(m.buttons(/^ARCHIVED 0$/)).toHaveLength(1)
    expect(list(m)).toEqual([`undo:${filed.rowKey}`])
    vi.advanceTimersByTime(UNDO_MS + 10)
    await settled()
    expect(m.buttons(/^UNDO$/)).toHaveLength(0)
    expect(m.buttons(/^ARCHIVED/)).toHaveLength(0)
    expect(m.buttons(/^MY DESIGNS 1$/)).toHaveLength(1)
    await m.unmount()
  })

  it('an identity switched to within the six seconds never sees the UNDO line or an empty ARCHIVED, and switching back does not bring it', async () => {
    const filed = made('Watchtower', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    const shrine = made('Sky Shrine', SEEN_SINCE + 5)
    hold([filed, shrine])
    const m = await openArchived()
    await press(buttonIn(rowOf(m, filed.rowKey)!, 'DELETE'))
    await press(buttonIn(confirm(m)!, 'DELETE FOREVER'))
    expect(m.says('Watchtower is deleted.')).toBe(true)
    expect(m.buttons(/^ARCHIVED 0$/)).toHaveLength(1)
    const other = getPublicKey(generateSecretKey())
    useBlueprints.setState({ owner: other, cards: [], gone: new Map() })
    await settled()
    expect(m.says('is deleted.')).toBe(false)
    expect(m.buttons(/^UNDO$/)).toHaveLength(0)
    expect(m.buttons(/^ARCHIVED/)).toHaveLength(0)
    // Back to the first identity, still inside the six seconds: the line was let go.
    useBlueprints.setState({ owner: me, cards: [shrine], gone: new Map([[filed.rowKey, { rowKey: filed.rowKey, owner: me, id: filed.record.id, deleted: ARCHIVED_AT + 1 }]]) })
    await settled()
    expect(m.buttons(/^UNDO$/)).toHaveLength(0)
    expect(m.buttons(/^ARCHIVED/)).toHaveLength(0)
    await m.unmount()
  })

  it('UNDO within six seconds puts back exactly what was there, in its place, in the database too', async () => {
    const filed = made('Watchtower', SEEN_SINCE + 4, { archived: ARCHIVED_AT, built: 3 })
    const other = made('Low Gate', SEEN_SINCE + 3, { archived: ARCHIVED_AT })
    hold([filed, other])
    const before = JSON.stringify(filed)
    const m = await openArchived()
    await press(buttonIn(rowOf(m, filed.rowKey)!, 'DELETE'))
    await press(buttonIn(confirm(m)!, 'DELETE FOREVER'))
    await waitFor(async () => (await stored(me)).tombs.length === 1)
    await m.press(/^UNDO$/)
    expect(m.buttons(/^UNDO$/)).toHaveLength(0)
    expect(list(m)).toEqual([filed.rowKey, other.rowKey])
    expect(B().cards.find((c) => c.rowKey === filed.rowKey)).toBe(filed)
    expect(JSON.stringify(B().cards.find((c) => c.rowKey === filed.rowKey))).toBe(before)
    expect(B().gone.size).toBe(0)
    await waitFor(async () => (await stored(me)).tombs.length === 0)
    const back = await openBlueprintDb()
    try { expect(JSON.stringify((await readCards(back, me)).find((c) => c.rowKey === filed.rowKey))).toBe(before) } finally { back.close() }
    await m.unmount()
  })

  it('recordsFor (what a smash asks) no longer returns it; UNDO brings it back', async () => {
    const card = found('Pocket Cipher', SEEN_SINCE + 4)
    hold([])
    expect(B().addFound(card.record, undefined, fromYours())).toBeTruthy()
    const rowKey = `${me}/${card.record.id}`
    B().archive(rowKey, true)
    expect((await B().recordsFor(card.lookup)).map((r) => r.id)).toEqual([card.record.id])
    const out = B().remove(rowKey)
    expect('refused' in out).toBe(false)
    expect(await B().recordsFor(card.lookup)).toEqual([])
    if (!('refused' in out)) B().restore(out)
    expect((await B().recordsFor(card.lookup)).map((r) => r.id)).toEqual([card.record.id])
  })

  it('MINING is untouched by a delete, and finding the same blueprint again later brings it back without counting twice', () => {
    const card = found('Pocket Cipher', SEEN_SINCE + 4)
    hold([])
    B().addFound(card.record, undefined, fromYours())
    B().addMade({ lookup: 'ab'.repeat(32), record: record('Mine', sk, 'ab'.repeat(32)), secret: { cells: '', key: '00'.repeat(32), size: [2, 1, 1] }, prizeKind: 'sno' })
    const rowKey = `${me}/${card.record.id}`
    B().archive(rowKey, true)
    const totals = (): unknown => structuredClone(totalsOf(miningRecordFor(me)).c)
    const before = totals()
    expect(before).toMatchObject({ bpFound: 1, bpMade: 1 })
    expect('refused' in B().remove(rowKey)).toBe(false)
    expect(totals()).toEqual(before)
    // Found again: it comes back (no tombstone), and MINING counted it once already.
    expect(B().addFound(card.record, undefined, fromYours())).toBeTruthy()
    expect(B().gone.has(rowKey)).toBe(false)
    expect(totals()).toEqual(before)
  })

  it('another identity\'s cards are untouched, even the same blueprint, and its rows cannot be deleted from here', async () => {
    const otherSk = generateSecretKey()
    const other = getPublicKey(otherSk)
    const mineCard = made('Watchtower', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    // The same blueprint held by the other identity on this device, archived there too.
    const theirs: BlueprintCard = { ...mineCard, rowKey: `${other}/${mineCard.record.id}`, owner: other }
    const d = await openBlueprintDb()
    await writeCards(d, [mineCard, theirs])
    d.close()
    hold([mineCard])
    expect(B().remove(theirs.rowKey)).toEqual({ refused: NOT_HELD })
    expect('refused' in B().remove(mineCard.rowKey)).toBe(false)
    await waitFor(async () => (await stored(me)).tombs.length === 1)
    expect(await stored(other)).toEqual({ cards: [theirs.rowKey], tombs: [] })
    // Switched to the other identity: its card is there, and nothing of the delete follows.
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: other } })
    await B().load(other)
    expect(B().cards.map((c) => c.rowKey)).toEqual([theirs.rowKey])
    expect(B().gone.size).toBe(0)
  })

  it('a hotbar slot pointing at it empties, nothing else on the bar changes; UNDO puts it back in that slot', () => {
    const filed = made('Watchtower', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    hold([filed])
    hotbarWith(me, { kind: 'blueprint', id: filed.rowKey, name: 'Watchtower' })
    const out = B().remove(filed.rowKey)
    if ('refused' in out) throw new Error(out.refused)
    expect(out.slot).toBe(2)
    const inv = useTerrain.getState().inventory
    expect(inv.held?.every((e) => e === null)).toBe(true)
    expect(inv.slot).toBe(0)
    expect(inv.hotbar).toEqual(new Array(9).fill(0))
    expect(B().restore(out)).toBe(true)
    expect(useTerrain.getState().inventory.held?.[2]).toMatchObject({ kind: 'blueprint', id: filed.rowKey })
    expect(useTerrain.getState().inventory.slot).toBe(0)
  })

  it('the same in slot 1, which takes anything now (typed slots, #1157): emptied by the delete, refilled by UNDO', () => {
    const filed = made('Watchtower', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    hold([filed])
    hotbarWith(me, { kind: 'blueprint', id: filed.rowKey, name: 'Watchtower' }, 0)
    const out = B().remove(filed.rowKey)
    if ('refused' in out) throw new Error(out.refused)
    expect(out.slot).toBe(0)
    expect(useTerrain.getState().inventory.held?.[0] ?? null).toBeNull()
    expect(B().restore(out)).toBe(true)
    expect(useTerrain.getState().inventory.held?.[0]).toMatchObject({ kind: 'blueprint', id: filed.rowKey })
  })

  it('a field still loading at the delete empties the slot once its hotbar is read, unless UNDO came first', async () => {
    const filed = made('Watchtower', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    const entry: HeldEntry = { kind: 'blueprint', id: filed.rowKey, name: 'Watchtower' }
    for (const undo of [true, false]) {
      hold([filed])
      hotbarWith(me, entry)
      let read = (): void => {}
      const field = terrainSession as TerrainSession
      field.kept = 'loading'
      field.ready = new Promise<void>((r) => { read = r })
      const out = B().remove(filed.rowKey)
      if ('refused' in out) throw new Error(out.refused)
      expect(out.slot).toBe(-1)
      if (undo) expect(B().restore(out)).toBe(true)
      field.kept = 'ready'
      read()
      await settled()
      if (undo) expect(useTerrain.getState().inventory.held?.[2]).toMatchObject({ kind: 'blueprint', id: filed.rowKey })
      else expect(useTerrain.getState().inventory.held?.[2] ?? null).toBeNull()
    }
  })

  it('another identity\'s hotbar is never touched', () => {
    const filed = made('Watchtower', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    hold([filed])
    const other = getPublicKey(generateSecretKey())
    hotbarWith(other, { kind: 'blueprint', id: filed.rowKey, name: 'Watchtower' })
    const out = B().remove(filed.rowKey)
    if ('refused' in out) throw new Error(out.refused)
    expect(out.slot).toBe(-1)
    expect(useTerrain.getState().inventory.held?.[2]).toMatchObject({ kind: 'blueprint', id: filed.rowKey })
  })

  it('after a reload the deleted card stays gone: the tombstone is read back through blueprintDb', async () => {
    const filed = made('Watchtower', SEEN_SINCE + 4, { archived: ARCHIVED_AT })
    const kept = made('Low Gate', SEEN_SINCE + 3)
    const d = await openBlueprintDb()
    await writeCards(d, [filed, kept])
    d.close()
    useBlueprints.setState({ owner: '', loadedFor: '', cards: [], gone: new Map() })
    await B().load(me)
    expect(B().cards.map((c) => c.rowKey).sort()).toEqual([filed.rowKey, kept.rowKey].sort())
    expect('refused' in B().remove(filed.rowKey)).toBe(false)
    await waitFor(async () => (await stored(me)).tombs.length === 1)
    // A reload: nothing in memory, everything read again.
    useBlueprints.setState({ owner: '', loadedFor: '', cards: [], gone: new Map() })
    await B().load(me)
    expect(B().cards.map((c) => c.rowKey)).toEqual([kept.rowKey])
    expect(B().gone.get(filed.rowKey)).toMatchObject({ owner: me, id: filed.record.id })
    expect(await B().recordsFor(filed.lookup)).toEqual([])
  })
})
