/**
 * blockTapZoom.test.tsx - a block tapped in the scene keeps the zoom (owner, 2026-12-10).
 *
 * Item 54b: "when i tap on a block, the view suddenly changes to 2^34. it shouldnt do that". A tap keeps the zoom the
 * player had, at 2^0, 2^20 and 2^40, with the scrubber shut or open; the ways to view a block from a number (the
 * scrubber's arrows) still frame it at stopScale.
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
import { mount } from '../../test/elementRoot'
import { useCyberspace } from '../../store/useCyberspace'
import { getStopByHeight, stopScale, useHyperspace } from '../../store/useHyperspace'
import { CITY_SCALE_EXP } from '../../lib/hyperspace/city'
import { selectStopInScene, stopPosition, viewStop } from '../HyperspacePanel'
import { setRecallBehind, viewToAvatar } from '../../store/padMode'
import { LineScrubber } from '../LineScrubber'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { document?: unknown }).document ??= { visibilityState: 'visible', addEventListener: () => undefined, removeEventListener: () => undefined }

const READY = { status: 'ready' as const, loaded: 900000, total: 900000, error: null, source: 'relay' as const }
const cs = () => useCyberspace.getState()
const hs = () => useHyperspace.getState()
const settle = () => new Promise((r) => setTimeout(r, 5))

// RECALL that stays in VIEW, as it does wherever it is not the way back behind you (store/viewToggle.ts, with its own tests).
setRecallBehind(() => false)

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

describe('RECALL after a block tapped in the scene (review of #1230)', () => {
  it('a hand zoom to 2^40, a block tapped, RECALL: the zoom stays at 2^40 (a tap at the zoom you are at is no far look)', () => {
    useCyberspace.setState({ scaleExp: 0 })
    cs().focusOn(cs().position, cs().plane, 'VIEW', undefined, true, false, { view: true })
    cs().adjustScale(40)
    expect(cs().scaleExp).toBe(40)
    selectStopInScene(500000)
    expect(cs().scaleExp).toBe(40)
    expect(cs().farLook).toBeNull()
    viewToAvatar()
    expect(cs().cursor).toEqual(cs().position)
    expect(cs().scaleExp).toBe(40)
  })

  it('a block viewed from a number (stopScale, another zoom) is a far look: RECALL comes home at the hand zoom from before it', () => {
    useCyberspace.setState({ scaleExp: 0 })
    cs().focusOn(cs().position, cs().plane, 'VIEW', undefined, true, false, { view: true })
    cs().adjustScale(40)
    const stop = getStopByHeight(500001)!
    viewStop(stop)
    expect(cs().scaleExp).toBe(stopScale(stop))
    expect(cs().farLook).toBe(stopScale(stop) !== 40 ? 40 : null)
    viewToAvatar()
    expect(cs().scaleExp).toBe(40)
  })

  it('and so is the Cyber City, block 500,000, at its own zoom (2026-12-30)', () => {
    useCyberspace.setState({ scaleExp: 0 })
    cs().focusOn(cs().position, cs().plane, 'VIEW', undefined, true, false, { view: true })
    cs().adjustScale(40)
    viewStop(getStopByHeight(500000)!)
    expect(cs().scaleExp).toBe(CITY_SCALE_EXP)
    viewToAvatar()
    expect(cs().scaleExp).toBe(40)
  })
})

describe('54b: a tap on a block keeps the zoom', () => {
  for (const zoom of [0, 20, 40]) {
    it(`at 2^${zoom}, the scrubber shut`, () => {
      useCyberspace.setState({ scaleExp: zoom })
      selectStopInScene(500000)
      expect(cs().scaleExp).toBe(zoom)
      // It is still selected: in VIEW, on the block, the cursor on it.
      expect(hs().viewedStop).toBe(500000)
      expect(cs().focus?.view).toBe(true)
      expect(cs().cursor).toEqual(stopPosition(getStopByHeight(500000)!))
    })

    it(`at 2^${zoom}, the scrubber open on another block (its readout follows, no fly to 2^34)`, async () => {
      const m = await mount(createElement(LineScrubber))
      useHyperspace.setState({ scrubHeight: 500001 })
      await settle()
      useCyberspace.setState({ scaleExp: zoom })
      selectStopInScene(500000)
      await settle()
      expect(hs().scrubHeight).toBe(500000)
      expect(hs().viewedStop).toBe(500000)
      expect(cs().scaleExp).toBe(zoom)
      await m.unmount()
    })
  }

  it('a tap on a block already selected keeps the zoom the player has zoomed to since', () => {
    selectStopInScene(500000)
    useCyberspace.setState({ scaleExp: 7 })
    selectStopInScene(500000)
    expect(cs().scaleExp).toBe(7)
  })

  it('the scrubber\'s arrows still frame the block at stopScale (viewing from a number, not a tap)', async () => {
    const m = await mount(createElement(LineScrubber))
    useHyperspace.setState({ scrubHeight: 500000 })
    await settle()
    useCyberspace.setState({ scaleExp: 12 })
    useHyperspace.setState({ scrubHeight: 500001 })
    await settle()
    expect(cs().scaleExp).toBe(stopScale({ kind: 'port' }))
    await m.unmount()
  })
})
