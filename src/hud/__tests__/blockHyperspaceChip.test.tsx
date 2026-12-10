/**
 * blockHyperspaceChip.test.tsx - a block tapped in the scene (owner, 2026-12-10).
 *
 * Item 54: "when you tap a block, it should enable the hyperspace chip while it is selected", and "thats not a
 * tutorial thing, just in general when you tap a block the hyperspace chip should be available". The HYPERSPACE chip
 * shows at the stack's foot while the block is selected, opens the scrubber on that block, and goes when the block
 * is deselected (a tap elsewhere, NUDGE, RECALL, leaving VIEW).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})
vi.mock('../../lib/workers', async (orig) => ({ ...(await orig() as object), postProof: () => {}, cancelProof: () => {} }))
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../useRideQuote', () => ({ useRideQuote: () => ({ status: 'hidden' }) }))
// Two ports in ideaspace, a few cells apart: the stops a tap can select.
vi.mock('../../store/useHyperspace', async (o) => {
  const real = await o() as Record<string, unknown>
  const stop = (height: number) => ({ height, kind: 'port', merkleRoot: 'ab'.repeat(32), blockHash: 'cd'.repeat(32), coordExact: (5n << 200n) + BigInt(height) * 8n + 1n, coordApprox: (5n << 200n) + BigInt(height) * 8n + 1n })
  return { ...real, getStopByHeight: (h: number) => (h === 500000 || h === 500001 ? stop(h) : undefined) }
})

import { createElement } from 'react'
import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useCyberspace } from '../../store/useCyberspace'
import { useHyperspace } from '../../store/useHyperspace'
import { selectStopInScene } from '../HyperspacePanel'
import { BlockHyperspaceLine, blockChipLabel, blockChipShown, selectedBlockOf, tappedViewHolds } from '../LineScrubber'
import { useShardOffer } from '../shardOffer'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { document?: unknown }).document ??= { visibilityState: 'visible', addEventListener: () => undefined, removeEventListener: () => undefined }

const READY = { status: 'ready' as const, loaded: 900000, total: 900000, error: null, source: 'relay' as const }
const cs = () => useCyberspace.getState()
const hs = () => useHyperspace.getState()
const chip = (m: Mounted): Host | undefined => m.all().find((h) => h.type === 'button' && String(h.props.className ?? '').includes('linescrub__chip'))
const tap = (h: Host): void => { (h.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {} }) }
const settle = () => new Promise((r) => setTimeout(r, 5))

beforeEach(() => {
  cs().endSpectate()
  cs().clearFocus()
  useHyperspace.setState({ scrubHeight: null, viewOwned: false, viewedStop: null, destination: null, tipHeight: 900000, sync: READY })
  useCyberspace.setState({ scaleExp: 20 })
})
afterEach(() => {
  cs().endSpectate()
  cs().clearFocus()
  useHyperspace.setState({ scrubHeight: null, viewOwned: false, viewedStop: null, destination: null })
})

describe('54: the HYPERSPACE chip while a block is selected', () => {
  it('selectedBlockOf: only a hyperspace view with the cursor on its block', () => {
    const at = { x: 1n, y: 2n, z: 3n }
    const focus = { view: true, named: { position: at, plane: 1 as const } }
    expect(selectedBlockOf(true, 7, focus, at, 1)).toBe(7)
    expect(selectedBlockOf(false, 7, focus, at, 1)).toBeNull()
    expect(selectedBlockOf(true, null, focus, at, 1)).toBeNull()
    expect(selectedBlockOf(true, 7, null, at, 1)).toBeNull()
    expect(selectedBlockOf(true, 7, focus, { ...at, x: 9n }, 1)).toBeNull()
    expect(selectedBlockOf(true, 7, focus, at, 0)).toBeNull()
    expect(selectedBlockOf(true, 7, { view: false, named: focus.named }, at, 1)).toBeNull()
  })

  it('blockChipShown: not while the scrubber\'s own chip is up (open, or a destination set)', () => {
    expect(blockChipShown(false, null, 5)).toBe(true)
    expect(blockChipShown(false, null, null)).toBe(false)
    expect(blockChipShown(true, null, 5)).toBe(false)
    expect(blockChipShown(false, 9, 5)).toBe(false)
  })

  it("blockChipShown: not while a shard's OPEN chip is up, so nothing moves up when that goes", () => {
    expect(blockChipShown(false, null, 5, true)).toBe(false)
    expect(blockChipShown(false, null, 5, false)).toBe(true)
  })

  it('a shard offered after the block is selected: only the OPEN chip; the block chip back when it goes', async () => {
    const m = await mount(createElement(BlockHyperspaceLine))
    selectStopInScene(500000)
    await settle()
    expect(chip(m)).toBeDefined()
    useShardOffer.setState({ offer: { label: 'plaza tile' } as never })
    await settle()
    expect(chip(m)).toBeUndefined()
    useShardOffer.setState({ offer: null })
    await settle()
    expect(chip(m)).toBeDefined()
    await m.unmount()
  })

  it('tappedViewHolds: the tap\'s view, while the cursor and the zoom it kept are unchanged', () => {
    const at = { x: 1n, y: 2n, z: 3n }
    const focus = { view: true, named: { position: at, plane: 1 as const } }
    const tapped = { height: 7, scaleExp: 3 }
    expect(tappedViewHolds(7, tapped, true, 7, focus, at, 1, 3)).toBe(true)
    // A zoom since the tap, a NUDGE (the cursor off the block), another block, or no tap at all: the scrubber frames it.
    expect(tappedViewHolds(7, tapped, true, 7, focus, at, 1, 5)).toBe(false)
    expect(tappedViewHolds(7, tapped, true, 7, focus, { ...at, x: 2n }, 1, 3)).toBe(false)
    expect(tappedViewHolds(8, tapped, true, 7, focus, at, 1, 3)).toBe(false)
    expect(tappedViewHolds(7, null, true, 7, focus, at, 1, 3)).toBe(false)
  })

  it('says the block once the line is ready, the sync until then; no instruction words', () => {
    expect(blockChipLabel('ready', 1, 1, true, 500000)).toBe('HYPERSPACE · BLOCK 500000')
    expect(blockChipLabel('syncing', 40, 100, false, 500000)).toBe('HYPERSPACE SYNCING 40%')
    expect(blockChipLabel('ready', 1, 1, true, 500000)).not.toMatch(/TAP|HOLD|PRESS/)
  })

  it('select shows it; its tap opens the scrubber on the block; closing brings it back', async () => {
    const m = await mount(createElement(BlockHyperspaceLine))
    expect(chip(m)).toBeUndefined()
    selectStopInScene(500000)
    await settle()
    const c = chip(m)
    expect(c).toBeDefined()
    expect(textOf(c!)).toBe('HYPERSPACE · BLOCK 500000')
    expect(c!.props.disabled).toBe(false)
    tap(c!)
    await settle()
    expect(hs().scrubHeight).toBe(500000)
    // The open scrubber's chip is the one up now (at the top of the stack): this one steps aside.
    expect(chip(m)).toBeUndefined()
    useHyperspace.setState({ scrubHeight: null })
    await settle()
    expect(chip(m)).toBeDefined()
    await m.unmount()
  })

  it('is drawn on its own line at the stack\'s foot, apart from the chips above it', async () => {
    const m = await mount(createElement(BlockHyperspaceLine))
    selectStopInScene(500000)
    await settle()
    const line = m.all().find((h) => h.props.className === 'blockchip-line')
    expect(line).toBeDefined()
    expect(line!.children.length).toBe(1)
    await m.unmount()
  })

  it('a tap elsewhere in VIEW (the cursor off the block) hides it', async () => {
    const m = await mount(createElement(BlockHyperspaceLine))
    selectStopInScene(500000)
    await settle()
    expect(chip(m)).toBeDefined()
    const c = cs().cursor
    cs().aimView({ ...c, x: c.x + (1n << 30n) }, cs().anchorPlane)
    await settle()
    expect(chip(m)).toBeUndefined()
    await m.unmount()
  })

  it('RECALL or leaving VIEW (the focus cleared) hides it', async () => {
    const m = await mount(createElement(BlockHyperspaceLine))
    selectStopInScene(500000)
    await settle()
    expect(chip(m)).toBeDefined()
    cs().clearFocus()
    await settle()
    expect(chip(m)).toBeUndefined()
    expect(hs().viewOwned).toBe(false)
    await m.unmount()
  })

  it('another view taking its place hides it', async () => {
    const m = await mount(createElement(BlockHyperspaceLine))
    selectStopInScene(500000)
    await settle()
    cs().viewAt({ x: 5n, y: 5n, z: 5n }, 0, 'SOMEWHERE ELSE')
    await settle()
    expect(chip(m)).toBeUndefined()
    await m.unmount()
  })

  it('a destination set: the scrubber\'s own chip carries it, so this one does not double it', async () => {
    useHyperspace.setState({ destination: 123 })
    const m = await mount(createElement(BlockHyperspaceLine))
    selectStopInScene(500000)
    await settle()
    expect(chip(m)).toBeUndefined()
    await m.unmount()
  })

  it('the line not ready: shown, but not pressable', async () => {
    useHyperspace.setState({ sync: { ...READY, status: 'syncing', loaded: 40, total: 100 } })
    const m = await mount(createElement(BlockHyperspaceLine))
    selectStopInScene(500000)
    await settle()
    expect(chip(m)?.props.disabled).toBe(true)
    await m.unmount()
  })
})
