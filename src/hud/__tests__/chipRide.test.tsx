/**
 * chipRide.test.tsx - BOARD and the two ride buttons on the HYPERSPACE chip
 * (arkinox, 2026-11-30: "copy the BOARD and the 2 ride buttons into the
 * hyperspace chip so you don't need to open the menu to initiate a
 * hyperspace ride").
 *
 * What is checked: a tap on the chip opens the overlay with the controls;
 * each button does what the menu's does (the same store calls, in the same
 * order); a second tap right after the opening is ignored; the chip's
 * buttons are lit and dark exactly when the menu's are; and spectating
 * shows none of them.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
})
const quote = vi.hoisted(() => ({ state: { status: 'hidden' } as unknown }))
vi.mock('../useRideQuote', () => ({ useRideQuote: () => quote.state }))
vi.mock('../../lib/hyperspace/ridePool', async (o) => ({
  ...(await o() as object),
  rideBenchmark: () => ({ msPerBlock: 0.5, workers: 7 }),
  calibrate: () => new Promise(() => {}),
}))
vi.mock('../../lib/proofCapability', async (o) => {
  const real = await o() as typeof import('../../lib/proofCapability')
  return { ...real, rideCapabilityIssue: () => real.rideCapabilityIssue(true) }
})
vi.mock('../../lib/workers', async (o) => ({ ...(await o() as object), postProof: () => {}, cancelProof: () => {} }))
vi.mock('../../lib/hyperspace/station', async (o) => ({ ...(await o() as object), findStation: () => ({ stop: { height: 100, kind: 'port', coordApprox: (5n << 200n) + 1n }, distance: 3 }) }))
vi.mock('../../store/useHyperspace', async (o) => ({
  ...(await o() as object),
  getStopByHeight: (height: number) => ({ height, kind: 'port', merkleRoot: 'ab'.repeat(32), blockHash: 'cd'.repeat(32), coordExact: (5n << 200n) + 1n, coordApprox: (5n << 200n) + 1n }),
  getBlockHash: () => 'cd'.repeat(32),
  firstUnhashedHeight: () => null,
}))

import { createElement } from 'react'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { enterHyperspaceTemplate, type NostrEvent } from '../../lib/events'
import { useCyberspace } from '../../store/useCyberspace'
import { useHyperspace } from '../../store/useHyperspace'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { HyperspacePanel, useRideRun } from '../HyperspacePanel'
import { ChipRide, OPEN_GUARD_MS, tooSoonAfterOpen } from '../ChipRide'
import { LineScrubber } from '../LineScrubber'

const OFFER = { fromHeight: 100, toHeight: 105, costMsats: 944_000, estSeconds: 571, estTime: '~10 min' }
const READY = { status: 'ready' as const, loaded: 111, total: 111, error: null, source: 'relay' as const }

/** Off the line at a fresh spawn, with block 105 as the destination. */
async function offLine(): Promise<void> {
  useCyberspace.setState({ events: [], spectate: null, exploreIndex: null, transit: null })
  await placeSpawn()
  useHyperspace.setState({ destination: 105, tipHeight: 110, sync: READY, scrubHeight: null })
}

/** Boarded: an enter-hyperspace head, as the panel's own tests build it. */
async function boarded(): Promise<void> {
  await offLine()
  const s = useCyberspace.getState()
  const pk = s.identity.pubkey
  const enter = await s.signEvent(enterHyperspaceTemplate({ createdAt: s.events[0].created_at + 1, genesisId: s.genesisId, previousId: s.prevEventId, coordHex: pk, proofHash: 'a'.repeat(64) })) as NostrEvent
  const { x, y, z, plane } = coordToXyz(hexToCoord(pk))
  useCyberspace.setState({ events: [...s.events, enter], prevEventId: enter.id, position: { x, y, z }, headPlane: plane, plane, transit: { stage: 'boarded', enterEventId: enter.id, enterCoordHex: pk }, chainConflict: null })
}

/** What a press reached, in order: the store calls BOARD and the two rides make first. */
const calls: string[] = []
const realStore = { boardHyperspace: useCyberspace.getState().boardHyperspace, confirmHeadNow: useCyberspace.getState().confirmHeadNow }
function spyStore(): void {
  calls.length = 0
  useCyberspace.setState({
    boardHyperspace: async () => { calls.push('board'); return 'stopped here by the test' },
    // Both rides confirm the head first; HOSAKA's flag says which ride asked.
    confirmHeadNow: async () => { calls.push(useRideRun.getState().hosaka ? 'ride-hosaka' : 'ride-here'); return 'stopped here by the test' },
  } as never)
}

/** The host whose class list holds `cls`. */
function byClass(m: Mounted, cls: string): Host | undefined {
  return m.all().find((h) => String(h.props.className ?? '').split(/\s+/).includes(cls))
}

/**
 * A tap on a chip button as React delivers it: the controls' capture
 * handler first (the opening guard), then the button's own onClick unless
 * the capture stopped it.
 */
async function tapChip(m: Mounted, words: string): Promise<void> {
  const [b] = m.buttons(words)
  if (!b) throw new Error(`no button says ${words}`)
  if (b.props.disabled) throw new Error(`the button ${textOf(b)} is disabled`)
  let stopped = false
  const capture = byClass(m, 'chipride')?.props.onClickCapture as ((e: unknown) => void) | undefined
  capture?.({ preventDefault: () => {}, stopPropagation: () => { stopped = true } })
  if (!stopped) (b.props.onClick as () => void)()
  await settled()
}

/** Whether the button saying `words` is lit, or null when it is not there. */
function lit(m: Mounted, words: string): boolean | null {
  const b = m.buttons(words).find((h) => textOf(h).includes(words))
  return b ? !b.props.disabled : null
}

let clock = 0
const now = (): number => clock

beforeEach(() => {
  quote.state = { status: 'hidden' }
  clock = 0
  useRideRun.setState({ progress: null, hosaka: false, path: null, error: null, boarding: false })
})
afterEach(() => { useCyberspace.setState(realStore); calls.length = 0 })

describe('the HYPERSPACE chip', () => {
  it('a tap on the chip opens the overlay with BOARD and RIDE', async () => {
    await offLine()
    const m = await mount(createElement(LineScrubber))
    expect(m.buttons('BOARD')).toHaveLength(0)
    const chip = m.buttons('HYPERSPACE')[0]
    ;(chip.props.onPointerDown as (e: unknown) => void)({ preventDefault: () => {}, stopPropagation: () => {} })
    await settled()
    expect(m.buttons('BOARD')).toHaveLength(1)
    expect(m.buttons(/^RIDE$/)).toHaveLength(1)
    // The chip still names the state, and SET DESTINATION is still there above.
    expect(textOf(chip)).toContain('HYPERSPACE 105')
    expect(m.says('DESTINATION: BLOCK 105')).toBe(true)
    await m.unmount()
  })

  it('priced by HOSAKA: BOARD, RIDE HERE and RIDE VIA HOSAKA, with the pay terms', async () => {
    await boarded()
    quote.state = { status: 'ready', offer: OFFER }
    const m = await mount(createElement(ChipRide, { now }))
    expect(m.buttons('BOARDED')).toHaveLength(1)
    expect(lit(m, 'RIDE HERE')).toBe(true)
    expect(lit(m, 'RIDE VIA HOSAKA')).toBe(true)
    expect(m.says('944 SATS')).toBe(true)
    expect(m.says('Payments are final.')).toBe(true)
    await m.unmount()
  })

  it('while HOSAKA is asked the place is kept: RIDE VIA HOSAKA dark, saying ASKING', async () => {
    await boarded()
    quote.state = { status: 'loading' }
    const m = await mount(createElement(ChipRide, { now }))
    expect(lit(m, 'RIDE HERE')).toBe(true)
    expect(lit(m, 'RIDE VIA HOSAKA')).toBe(false)
    expect(m.says('ASKING')).toBe(true)
    expect(byClass(m, 'chipride__terms')?.props.className).toContain('is-waiting')
    await m.unmount()
  })

  it('an immediate second tap lands on nothing; after the guard it presses', async () => {
    expect(tooSoonAfterOpen(0, OPEN_GUARD_MS - 1)).toBe(true)
    expect(tooSoonAfterOpen(0, OPEN_GUARD_MS)).toBe(false)
    await offLine()
    spyStore()
    const m = await mount(createElement(ChipRide, { now }))
    clock = 120
    await tapChip(m, 'BOARD')
    expect(calls).toEqual([])
    clock = OPEN_GUARD_MS + 1
    await tapChip(m, 'BOARD')
    expect(calls).toEqual(['board'])
    await m.unmount()
  })

  it('each button makes the same calls as the menu\'s', async () => {
    // BOARD, off the line.
    await offLine()
    spyStore()
    let panel = await mount(createElement(HyperspacePanel))
    await panel.press('BOARD')
    const menuBoard = [...calls]
    spyStore()
    let chip = await mount(createElement(ChipRide, { now }))
    clock = 10_000
    await tapChip(chip, 'BOARD')
    expect(menuBoard).toEqual(['board'])
    expect(calls).toEqual(menuBoard)
    // The refusal shows in both, from the one store.
    expect(chip.says('stopped here by the test')).toBe(true)
    await panel.unmount(); await chip.unmount()

    // RIDE HERE and RIDE VIA HOSAKA, boarded and priced.
    await boarded()
    quote.state = { status: 'ready', offer: OFFER }
    for (const words of ['RIDE HERE', 'RIDE VIA HOSAKA']) {
      useRideRun.setState({ error: null })
      spyStore()
      clock = 0
      panel = await mount(createElement(HyperspacePanel))
      await panel.press(words)
      const menu = [...calls]
      spyStore()
      chip = await mount(createElement(ChipRide, { now }))
      clock = 10_000
      await tapChip(chip, words)
      expect(menu).toEqual([words === 'RIDE HERE' ? 'ride-here' : 'ride-hosaka'])
      expect(calls).toEqual(menu)
      await panel.unmount(); await chip.unmount()
    }
  })

  it('lit and dark exactly when the menu\'s buttons are', async () => {
    const compare = async (words: string[]): Promise<void> => {
      const panel = await mount(createElement(HyperspacePanel))
      const chip = await mount(createElement(ChipRide, { now }))
      for (const w of words) expect([w, lit(chip, w)]).toEqual([w, lit(panel, w)])
      await panel.unmount(); await chip.unmount()
    }
    // Off the line: BOARD lit, RIDE dark.
    await offLine()
    await compare(['BOARD', 'RIDE'])
    // No destination: both dark.
    useHyperspace.setState({ destination: null })
    await compare(['BOARD', 'RIDE'])
    // Boarding under way: BOARDING, dark.
    useHyperspace.setState({ destination: 105 })
    useRideRun.setState({ boarding: true })
    await compare(['BOARDING'])
    useRideRun.setState({ boarding: false })
    // Boarded and priced: both rides lit; a HOSAKA job kept holds HOSAKA dark in both.
    await boarded()
    quote.state = { status: 'ready', offer: OFFER }
    await compare(['RIDE HERE', 'RIDE VIA HOSAKA'])
    useCyberspace.setState({ cloud: { ...useCyberspace.getState().cloud, status: 'computing' } })
    await compare(['RIDE HERE', 'RIDE VIA HOSAKA'])
    useCyberspace.setState({ cloud: { ...useCyberspace.getState().cloud, status: 'idle' } })
    // A zero-length ride: dark in both.
    useHyperspace.setState({ destination: 100 })
    quote.state = { status: 'hidden' }
    await compare(['RIDE'])
  })

  it('BOARD from the chip keeps the overlay open at the same block', async () => {
    await offLine()
    // Scrubbing to a block owns a hyperspace view; boarding ends that view, which used to close the overlay.
    useHyperspace.setState({ scrubHeight: 105, viewOwned: true })
    spyStore()
    const m = await mount(createElement(LineScrubber))
    expect(m.buttons('BOARD')).toHaveLength(1)
    // Past the opening guard, with the overlay's own clock.
    await new Promise((r) => setTimeout(r, OPEN_GUARD_MS + 50))
    await tapChip(m, 'BOARD')
    expect(calls).toEqual(['board'])
    expect(useHyperspace.getState().scrubHeight).toBe(105)
    expect(m.says('BLOCK 105')).toBe(true)
    expect(m.buttons('BOARD')).toHaveLength(1)
    expect(m.buttons(/^RIDE$/)).toHaveLength(1)
    await m.unmount()
    useHyperspace.setState({ scrubHeight: null, viewOwned: false })
  })

  it('spectating: no BOARD and no ride on the chip', async () => {
    await offLine()
    useHyperspace.setState({ scrubHeight: 105 })
    useCyberspace.setState({ spectate: { actions: [] } as never })
    const scrub = await mount(createElement(LineScrubber))
    const chip = await mount(createElement(ChipRide, { now }))
    for (const m of [scrub, chip]) {
      expect(m.buttons('BOARD')).toHaveLength(0)
      expect(m.buttons('RIDE')).toHaveLength(0)
    }
    await scrub.unmount(); await chip.unmount()
    useCyberspace.setState({ spectate: null })
  })
})
