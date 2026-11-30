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
import { mount, textOf } from '../../test/elementRoot'
import { BlueprintTool } from '../blueprint/BlueprintTool'
import { useBlueprintTool } from '../../store/useBlueprintTool'
import { useBlueprints } from '../../store/useBlueprints'
import { useWorkshop } from '../../store/useWorkshop'
import { usePublished } from '../../store/usePublished'
import { useShardFolders } from '../../store/useShardFolders'
import { useCyberspace } from '../../store/useCyberspace'
import { useShardImport } from '../../store/useShardImport'
import { UNPUBLISHED_NOTE } from '../../lib/blueprint/prizeGuard'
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

/** On to SEAL with the chosen prize, press SEAL, and open what a finder opens. */
async function sealAndOpen(m: Awaited<ReturnType<typeof mount>>): Promise<Record<string, unknown>> {
  useBlueprintTool.setState({ step: 3, reveal: 'hidden', lock: 'standard', title: 'Test', sealing: false, error: null })
  // The SEAL button itself, not the step tab of the same word.
  const seal = m.all().find((h) => h.type === 'button' && String(h.props.className).includes('bpt-go--seal'))!
  ;(seal.props.onClick as () => void)()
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
    await m.press('ALL')
    expect(m.says('Silver Key')).toBe(true)
    await m.unmount()
  })

  it('one tap chooses any object; one never published says so once chosen, a published one does not', async () => {
    const m = await mount(createElement(BlueprintTool))
    expect(m.says(UNPUBLISHED_NOTE)).toBe(false)
    await m.press(/^TorchPublished$/)
    expect(useBlueprintTool.getState().prize?.shard.id).toBe('torch')
    expect(m.says(UNPUBLISHED_NOTE)).toBe(false)
    await m.press(/^Silver KeyNot published$/)
    expect(useBlueprintTool.getState().prize?.shard.id).toBe('key')
    expect(m.says(UNPUBLISHED_NOTE)).toBe(true)
    // No include step, no dialog: nothing else to press.
    for (const gone of ['USE AS PRIZE', 'LEAVE OUT']) expect(m.buttons(gone)).toHaveLength(0)
    await m.unmount()
  })

  it('an unpublished object shows the note and seals; the finder opens it', async () => {
    const m = await mount(createElement(BlueprintTool))
    await m.press(/^Silver KeyNot published$/)
    expect(m.says(UNPUBLISHED_NOTE)).toBe(true)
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
    expect(m.says(UNPUBLISHED_NOTE)).toBe(true)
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
    await m.unmount()
  }, 60_000)
})
