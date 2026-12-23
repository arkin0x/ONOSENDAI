/**
 * blueprintPrizePicker.test.tsx - the BLUEPRINT tool's prize step (owner,
 * 2026-11-27): no folder management inside the picker, only a read-only
 * folder filter. Since the owner's ruling of 2026-11-30 every workshop
 * object is a prize in one tap: a piece brought in from a zip with PUBLISH
 * off, a duplicate of one, anything never published. One never published
 * says so once chosen ("Unpublished. Finders get a copy."), with no dialog
 * and no bar, and seals; the finder opens the whole object, the pieces it
 * places from the workshop carried inside it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

// The sealed blueprint's row draws its shard's picture (terrain/PrizeIcon.tsx), which waits on window's clock.
;(globalThis as { window?: unknown }).window ??= globalThis

import { createElement, type ReactNode } from 'react'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
// After SEAL the sheet goes back to the list, whose rows ask for profiles on a timer.
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true, accepted: ['wss://relay.test'] })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryEach: vi.fn(async () => [{ url: 'wss://relay.test', outcome: 'answered', events: [] }]),
  relaySet: () => ['wss://relay.test'],
  connectRelay: vi.fn(async () => true),
  authForRead: vi.fn(async () => {}),
  subscribeOne: vi.fn(() => ({ close: () => {} })),
}))
vi.mock('../../lib/importFolders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/importFolders')>()),
  folderApi: vi.fn(() => null),
}))
vi.mock('../modalStack', () => ({ useModalStack: () => {}, Stacked: ({ children }: { children: ReactNode }) => children, leaveModals: () => {} }))
vi.mock('../ItemThumb', async () => {
  const { createElement: h } = await import('react')
  return { ItemThumb: ({ shard }: { shard?: { name?: string } }) => h('i', { 'data-thumb': shard?.name ?? '' }) }
})
vi.mock('../blueprint/BlueprintModel', async () => {
  const { createElement: h } = await import('react')
  return { BlueprintModel: () => h('i', { 'data-model': '' }) }
})
vi.mock('../blueprint/ExamineSheet', () => ({ ExamineSheet: () => null, constructionWords: () => '', materialsWords: () => '', prizeShort: () => '' }))

import { strToU8, zipSync } from 'fflate'
import { hexToBytes } from '@noble/hashes/utils.js'
import { mount, settled, textOf } from '../../test/elementRoot'
import { BlueprintTool } from '../blueprint/BlueprintTool'
import { useBlueprintTool } from '../../store/useBlueprintTool'
import { useBlueprints } from '../../store/useBlueprints'
import { useWorkshop } from '../../store/useWorkshop'
import { usePublished } from '../../store/usePublished'
import { useShardFolders } from '../../store/useShardFolders'
import { useCyberspace } from '../../store/useCyberspace'
import { useShardImport } from '../../store/useShardImport'
import { MISSING_NOTE, UNPUBLISHED_LINES, UNPUBLISHED_NOTE } from '../../lib/blueprint/prizeGuard'
import { saveLedger } from '../../lib/published'
import { openPrize, readRecord, type RecordEvent } from '../../lib/blueprint/format'
import { fromPayload, type ShardModel } from 'sno-core/shards'

const piece = (name: string, x = 1): string => JSON.stringify({ v: 2, name, unit: 0, mode: 'solid', vertices: [[0, 0, 0], [x, 0, 0], [0, x, 0], [0, 0, x]], colors: [0, 0, 0, 0], faces: [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]] })
const shard = (id: string, name: string): ShardModel => fromPayload(JSON.parse(piece(name)), id)!
const sign = async (t: { kind: number; created_at: number; tags: string[][]; content: string }): Promise<RecordEvent> => ({ ...t, id: 'e'.repeat(64), pubkey: 'b'.repeat(64), sig: 'c'.repeat(128) })

let me = ''

/** A zip brought in with PUBLISH off (it starts off), as the owner's kits come in. */
async function importOff(files: Record<string, string>): Promise<void> {
  const imp = useShardImport.getState()
  imp.close()
  await imp.openZip(new File([zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))], 'sample.zip', { type: 'application/zip' }))
  expect(useShardImport.getState().publish).toBe(false)
  await useShardImport.getState().start()
  useShardImport.getState().close()
}

type Mounted = Awaited<ReturnType<typeof mount>>

/** On to the SEAL step with the chosen prize. */
async function toSeal(): Promise<void> {
  useBlueprintTool.setState({ step: 3, reveal: 'hidden', lock: 'standard', title: 'Test', sealing: false, error: null })
  await settled()
}

/** Press SEAL itself, not the step tab of the same word. */
function pressSeal(m: Mounted): void {
  const seal = m.all().find((h) => h.type === 'button' && String(h.props.className).includes('bpt-go--seal'))!
  ;(seal.props.onClick as () => void)()
}

/** The tile's words as one line: each of its lines is its own element. */
const noteShown = (m: Mounted): boolean => UNPUBLISHED_LINES.every((line) => m.says(line))

/** On to SEAL with the chosen prize, press SEAL, and open what a finder opens. */
async function sealAndOpen(m: Mounted): Promise<Record<string, unknown>> {
  await toSeal()
  pressSeal(m)
  await vi.waitFor(() => expect([useBlueprintTool.getState().error, useBlueprints.getState().cards.length]).toEqual([null, 1]), { timeout: 30_000 })
  expect(useBlueprintTool.getState().error ?? null).toBeNull()
  const [card] = useBlueprints.getState().cards
  const record = readRecord(card.record as unknown as RecordEvent)!
  const prize = await openPrize(hexToBytes(card.secret!.key), record.sealed) as { type: string; payload: Record<string, unknown> }
  expect(prize.type).toBe('sno')
  return prize.payload
}

beforeEach(() => {
  me = useCyberspace.getState().identity.pubkey || 'f'.repeat(64)
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: me }, live: false, signEvent: sign as never })
  useWorkshop.setState({ shards: [shard('torch', 'Torch'), shard('key', 'Silver Key')], currentId: null, notice: null })
  usePublished.setState({ ledger: { torch: { at: 1, fp: '', pubkey: me } } })
  useShardFolders.setState({ storage: 'memory', tree: { folders: { f1: { id: 'f1', name: 'Folder 1', parent: null, at: 1 } }, assign: { torch: 'f1' }, collapsed: {}, alias: {} } })
  useBlueprints.setState({ cards: [], fresh: new Set() })
  saveLedger({ torch: { at: 1, fp: '', pubkey: me } })
  useBlueprintTool.setState({ open: true, view: 'make', step: 1, prize: null, arrangement: { size: [1, 1, 1], cells: Uint16Array.from([1]) } })
})

describe('the prize step', () => {
  it('has no folder management: only a read-only filter of chips', async () => {
    const m = await mount(createElement(BlueprintTool))
    const words = m.all().filter((h) => h.type === 'button').map((b) => textOf(b).trim())
    for (const banned of [/new folder/i, /rename/i, /delete/i, /^select$/i, /^move/i, /^folder$/i]) expect(words.some((w) => banned.test(w))).toBe(false)
    expect(words).toContain('ALL')
    expect(words).toContain('Folder 1')
    await m.press('Folder 1')
    expect(m.says('Silver Key')).toBe(false)
    expect(m.says('Torch')).toBe(true)
    // In a folder, ALL is behind the back chevron (hud/FolderChips.tsx).
    const back = m.all().find((h) => h.type === 'button' && h.props['aria-label'] === 'Back to ALL')!
    ;(back.props.onClick as () => void)()
    await settled()
    expect(m.says('Silver Key')).toBe(true)
    await m.unmount()
  })

  it('one tap chooses any object; one never published says so once chosen, a published one does not', async () => {
    const m = await mount(createElement(BlueprintTool))
    expect(noteShown(m)).toBe(false)
    await m.press(/^TorchPublished$/)
    expect(useBlueprintTool.getState().prize?.shard.id).toBe('torch')
    expect(noteShown(m)).toBe(false)
    await m.press(/^Silver KeyNot published$/)
    expect(useBlueprintTool.getState().prize?.shard.id).toBe('key')
    expect(noteShown(m)).toBe(true)
    // A screen reader hears the note with the name, chosen or not; a published tile has none.
    expect(m.buttons(/^Silver Key/)[0].props['aria-label']).toBe(`Silver Key: use as prize. ${UNPUBLISHED_NOTE}`)
    expect(m.buttons(/^Torch/)[0].props['aria-label']).toBe('Torch: use as prize')
    // No include step, no dialog: nothing else to press.
    for (const gone of ['USE AS PRIZE', 'LEAVE OUT']) expect(m.buttons(gone)).toHaveLength(0)
    await m.unmount()
  })

  it('an unpublished object shows the note and seals; the finder opens it', async () => {
    const m = await mount(createElement(BlueprintTool))
    await m.press(/^Silver KeyNot published$/)
    expect(noteShown(m)).toBe(true)
    const payload = await sealAndOpen(m)
    expect(payload.name).toBe('Silver Key')
    await m.unmount()
  }, 60_000)

  it('a piece imported from a zip with PUBLISH off is picked in one tap and seals', async () => {
    await importOff({ 'sample-kit/arch.json': piece('Arch') })
    const arch = useWorkshop.getState().shards.find((s) => s.name === 'arch')!
    expect(arch).toBeDefined()
    // The device keeps no kit list any more.
    expect(localStorage.getItem('onosendai:kit-pieces')).toBeNull()
    const m = await mount(createElement(BlueprintTool))
    await m.press(/^archNot published$/)
    expect(useBlueprintTool.getState().prize?.shard.id).toBe(arch.id)
    expect(noteShown(m)).toBe(true)
    const payload = await sealAndOpen(m)
    expect(payload.name).toBe('arch')
    await m.unmount()
  }, 60_000)

  it('a duplicate of an imported piece is picked and seals too', async () => {
    await importOff({ 'sample-kit/arch.json': piece('Arch') })
    const arch = useWorkshop.getState().shards.find((s) => s.name === 'arch')!
    const copyId = useWorkshop.getState().duplicate(arch.id)
    const m = await mount(createElement(BlueprintTool))
    await m.press(/^arch copyNot published$/)
    expect(useBlueprintTool.getState().prize?.shard.id).toBe(copyId)
    const payload = await sealAndOpen(m)
    expect(payload.name).toBe('arch copy')
    await m.unmount()
  }, 60_000)

  it('a piece that places others from the workshop seals with them inside it, so the finder gets the whole object', async () => {
    await importOff({
      'sample-kit/post.json': piece('Post', 2),
      'sample-kit/gate.json': JSON.stringify({ v: 2, name: 'Gate', unit: 0, mode: 'solid', vertices: [], colors: [], faces: [], refs: [['a', `33331:${'0'.repeat(64)}:sample-kit/post`]], parts: [[0, 0, 0, 0, 0, 0, 0, 0]] }),
    })
    const gate = useWorkshop.getState().shards.find((s) => s.name === 'gate')!
    expect(gate.refs?.length).toBe(1)
    const m = await mount(createElement(BlueprintTool))
    await m.press(/^gateNot published$/)
    const payload = await sealAndOpen(m)
    const carried = Object.values((payload.objects ?? {}) as Record<string, { name?: string }>)
    expect(carried.map((c) => c.name)).toContain('post')
    // Carried under a fresh address that says nothing: the piece's own d is nowhere in what the finder opens.
    expect(JSON.stringify(payload)).not.toContain('sample-kit/post')
    await m.unmount()
  }, 60_000)

  it('a piece placing one of yours that is neither here nor published notes it at SEAL, and seals', async () => {
    const gate = fromPayload({ v: 2, name: 'Gate', unit: 0, mode: 'solid', vertices: [], colors: [], faces: [], refs: [['a', `33331:${me}:post`], ['a', `33331:${me}:gone`]], parts: [[0, 0, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0, 1]] }, 'gate')!
    useWorkshop.setState({ shards: [gate, shard('post', 'Post')] })
    const m = await mount(createElement(BlueprintTool))
    await m.press(/^GateNot published$/)
    await toSeal()
    expect(m.says(MISSING_NOTE)).toBe(true)
    const payload = await sealAndOpen(m)
    expect(Object.keys((payload.objects ?? {}) as object)).toHaveLength(1)
    await m.unmount()
  }, 60_000)

  it('no note when every placed piece is carried or published', async () => {
    const gate = fromPayload({ v: 2, name: 'Gate', unit: 0, mode: 'solid', vertices: [], colors: [], faces: [], refs: [['a', `33331:${me}:post`], ['a', `33331:${me}:torch-public`]], parts: [[0, 0, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0, 1]] }, 'gate')!
    useWorkshop.setState({ shards: [gate, shard('post', 'Post')] })
    saveLedger({ 'torch-public': { at: 1, fp: '', pubkey: me } })
    const m = await mount(createElement(BlueprintTool))
    await m.press(/^GateNot published$/)
    await toSeal()
    expect(m.says(MISSING_NOTE)).toBe(false)
    await m.unmount()
  })

  it('a small piece whose carried pieces are too big for the record is refused as too big to seal', async () => {
    // Small on its own: it only places the big one. Carried inside it, the record is past 98,304 bytes (DECK-0010 §5.2).
    const n = 9000
    const big = fromPayload({ v: 2, name: 'Big', unit: 0, mode: 'solid', vertices: Array.from({ length: n }, (_, i) => [i % 30, Math.floor(i / 30) % 30, Math.floor(i / 900)]), colors: Array(n).fill(0), faces: [[0, 1, 2]] }, 'big')!
    expect(big).toBeTruthy()
    const gate = fromPayload({ v: 2, name: 'Gate', unit: 0, mode: 'solid', vertices: [], colors: [], faces: [], refs: [['a', `33331:${me}:big`]], parts: [[0, 0, 0, 0, 0, 0, 0, 0]] }, 'gate')!
    useWorkshop.setState({ shards: [gate, big] })
    const m = await mount(createElement(BlueprintTool))
    await m.press(/^GateNot published$/)
    await toSeal()
    pressSeal(m)
    await vi.waitFor(() => expect(useBlueprintTool.getState().error).toMatch(/Too big to seal with its pieces: choose fewer prize pictures, or a smaller prize/), { timeout: 30_000 })
    expect(useBlueprints.getState().cards).toHaveLength(0)
    await m.unmount()
  }, 60_000)

  it('a prize the format refuses once packed is refused before sealing, in its words', async () => {
    useWorkshop.setState({ shards: [{ ...shard('blank', 'Blank'), vertices: [], faces: [], colors: [] } as ShardModel] })
    const m = await mount(createElement(BlueprintTool))
    await m.press(/^BlankNot published$/)
    await toSeal()
    pressSeal(m)
    await settled()
    expect(useBlueprintTool.getState().error).toBe('This shard has no vertices and places nothing.')
    expect(useBlueprints.getState().cards).toHaveLength(0)
    await m.unmount()
  })
})
