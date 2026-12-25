/**
 * melodyTab.test.tsx: BAG > ITEMS > OTHER LOOT > MELODY (owner, 2026-12-25): the melodies saved from playing the
 * Voidsiren, newest first, each with its marks, PLAY (its notes on the tines, in the rhythm they were played in) and
 * DELETE, which asks first. No tab until one is saved; never under ALL or ARCHIVED. Nothing here reaches a network.
 */
import 'fake-indexeddb/auto'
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
const heard = vi.hoisted(() => [] as Array<{ midi: number; at: number }>)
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
// The confirmation drawn in place, its title, words and two buttons.
vi.mock('../ConfirmModal', async () => {
  const { createElement: h } = await import('react')
  return {
    ConfirmModal: (p: { title: string; body: unknown; confirmLabel: string; cancelLabel?: string; onConfirm: () => void; onCancel: () => void }) =>
      h('div', { role: 'alertdialog' }, h('h3', null, p.title), h('p', null, p.body as string), h('button', { onClick: p.onConfirm }, p.confirmLabel), h('button', { onClick: p.onCancel }, p.cancelLabel ?? 'CANCEL')),
  }
})
vi.mock('../../store/voidVoiceKeeper', () => ({ borrowVoidVoice: () => () => {} }))
vi.mock('../../lib/voidsiren/voice', () => ({ pluckTine: (i: number) => { heard.push({ midi: 72 + i, at: Date.now() }) } }))
vi.mock('../../lib/melody/voice', async (orig) => ({ ...(await orig<object>()), playNote: (midi: number) => { heard.push({ midi, at: Date.now() }) } }))

import { createElement } from 'react'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import { messageInnerTemplate } from '../../lib/hidden'
import type { HeldItem } from '../../lib/inventory'
import { lootTabs, inLootTab } from '../../lib/lootTabs'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { mountItemsAndBag, shutBag } from '../../test/bagMount'
import { useCyberspace } from '../../store/useCyberspace'
import { useInventory } from '../../store/useInventory'
import { useShards } from '../../store/useShards'
import { resetSavedMelodies, saveMelody, setMelodyTitle, setSavedMelodiesDeps, useSavedMelodies } from '../../store/savedMelodies'
import { SavedMelodyRows } from '../melody/SavedMelodyRows'

let me = ''
const at = { x: 1n, y: 2n, z: 3n }
const place = { lookupId: 'l', bagId: 'b', at: { x: '1', y: '2', z: '3' }, plane: 0 as const, height: 4 }
function shard(name: string, held: number): HeldItem {
  const ev = finalizeEvent(messageInnerTemplate(`${name} text`, at, 0, held), generateSecretKey()) as NostrEvent
  return { rowKey: `${me}/${ev.id}`, owner: me, id: ev.id, type: 'shard', name, event: ev, author: ev.pubkey, verified: true, source: 'taken', place, from: { chestId: 'c'.repeat(64), chestName: 'Wind Chest' }, at: held } as HeldItem
}
function memStorage() {
  const m = new Map<string, string>()
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) } }
}
const tabWords = (m: Mounted): string[] => m.all().filter((h) => h.type === 'button' && h.props.role === 'tab' && String(h.props.id ?? '').startsWith('loot-kinds-tab-')).map((t) => textOf(t))
const melodyRows = (m: Mounted): Host[] => m.all().filter((h) => h.type === 'li' && h.props['data-kind'] === 'melody')
const lit = (m: Mounted): number => m.all().filter((h) => /\bmmark\b/.test(String(h.props.className)) && /is-on/.test(String(h.props.className))).length

beforeEach(() => {
  me = getPublicKey(generateSecretKey())
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: me } })
  useShards.setState({ discovered: {} })
  useInventory.setState({ owner: me, items: {}, storage: 'memory' })
  resetSavedMelodies()
  setSavedMelodiesDeps({ self: () => me, live: () => false, storage: memStorage() })
  heard.length = 0
  shutBag()
})
afterEach(() => { setSavedMelodiesDeps(null); vi.useRealTimers() })

describe('the MELODY tab', () => {
  it('is not there until a melody is saved; then last, with its count; ALL keeps only the items', async () => {
    expect(lootTabs([], 0).map((t) => t.id)).toEqual(['all'])
    expect(lootTabs([shard('a', 1)], 2).map((t) => [t.label, t.count])).toEqual([['ALL', 1], ['SHARDS', 1], ['MELODY', 2]])
    expect(inLootTab([shard('a', 1)], 'melody')).toEqual([])
    useInventory.setState({ items: Object.fromEntries([shard('Start line', 5)].map((it) => [it.id, it])) })
    const m = await mountItemsAndBag({ open: 'loot' })
    expect(tabWords(m)).toEqual(['ALL 1', 'SHARDS 1'])
    saveMelody([{ midi: 72, ms: 0 }, { midi: 79, ms: 300 }])
    await settled()
    expect(tabWords(m)).toEqual(['ALL 1', 'SHARDS 1', 'MELODY 1'])
    expect(melodyRows(m)).toHaveLength(0)
    await m.press('MELODY 1')
    expect(melodyRows(m)).toHaveLength(1)
    expect(m.all().some((h) => h.type === 'li' && h.props['data-actions-row'] !== undefined)).toBe(false)
    await m.unmount()
  })
  it('lists them newest first, each with its marks and how many notes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-25T12:00:00Z'))
    saveMelody([{ midi: 72, ms: 0 }, { midi: 76, ms: 250 }, { midi: 79, ms: 500 }])
    vi.setSystemTime(Date.parse('2026-12-25T12:05:00Z'))
    saveMelody([{ midi: 96, ms: 0 }])
    const m = await mount(createElement('ul', null, createElement(SavedMelodyRows)))
    const rows = melodyRows(m)
    expect(rows).toHaveLength(2)
    expect(m.says('1 note')).toBe(true)
    expect(m.says('3 notes')).toBe(true)
    expect(lit(m)).toBe(4)
    await m.unmount()
  })
  it('PLAY sounds its notes in the rhythm they were played in, and STOP stops it', async () => {
    saveMelody([{ midi: 72, ms: 0 }, { midi: 76, ms: 120 }, { midi: 79, ms: 520 }])
    const m = await mount(createElement('ul', null, createElement(SavedMelodyRows)))
    const t0 = Date.now()
    await m.press('PLAY')
    await new Promise((r) => setTimeout(r, 1150))
    expect(heard.map((h) => h.midi)).toEqual([72, 76, 79])
    const times = heard.map((h) => h.at - t0)
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(100)
    expect(times[2] - times[1]).toBeGreaterThanOrEqual(370)
    heard.length = 0
    await m.press('PLAY')
    await m.press('STOP')
    await new Promise((r) => setTimeout(r, 600))
    expect(heard.map((h) => h.midi)).toEqual([72])
    await m.unmount()
  })
  it('DELETE asks first: CANCEL keeps it, DELETE FOREVER deletes it', async () => {
    saveMelody([{ midi: 80, ms: 0 }])
    const m = await mount(createElement('ul', null, createElement(SavedMelodyRows)))
    await m.press(/^DELETE$/)
    expect(m.says('Delete this melody?')).toBe(true)
    expect(useSavedMelodies.getState().melodies).toHaveLength(1)
    await m.press('CANCEL')
    expect(m.says('Delete this melody?')).toBe(false)
    expect(useSavedMelodies.getState().melodies).toHaveLength(1)
    await m.press(/^DELETE$/)
    await m.press('DELETE FOREVER')
    expect(useSavedMelodies.getState().melodies).toHaveLength(0)
    expect(melodyRows(m)).toHaveLength(0)
    await m.unmount()
  })
  it('its title is its name over the marks; TITLE gives, changes and takes it off in place', async () => {
    const { id } = saveMelody([{ midi: 80, ms: 0 }])
    setMelodyTitle(id!, 'Wind Chest')
    const m = await mount(createElement('ul', null, createElement(SavedMelodyRows)))
    expect(m.says('Wind Chest')).toBe(true)
    await m.press('TITLE')
    const field = (): Host => m.all().find((h) => h.type === 'input' && h.props['aria-label'] === 'Title')!
    expect(field().props.value).toBe('Wind Chest')
    ;(field().props.onChange as (e: unknown) => void)({ target: { value: 'Back Door' } })
    await settled()
    await m.press('CANCEL')
    expect(useSavedMelodies.getState().melodies[0].title).toBe('Wind Chest')
    await m.press('TITLE')
    ;(field().props.onChange as (e: unknown) => void)({ target: { value: 'Back Door' } })
    await settled()
    await m.press('SAVE')
    expect(useSavedMelodies.getState().melodies[0].title).toBe('Back Door')
    expect(m.says('Back Door')).toBe(true)
    await m.press('TITLE')
    ;(field().props.onChange as (e: unknown) => void)({ target: { value: '' } })
    await settled()
    await m.press('SAVE')
    expect(useSavedMelodies.getState().melodies[0].title).toBeUndefined()
    await m.unmount()
  })
})
