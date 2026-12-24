/**
 * takeAllKey.test.ts - the prize strip's TAKE ALL has a key, K (owner,
 * 2026-12-01: "take all needs a button because the mouse is captured on
 * desktop"), printed on the button with a mouse only; and the RECORD strip's
 * BACK has T (T and Esc go back to the blueprint tool while one is being
 * recorded). K answers only while the strip would show: prizes here, no
 * blueprint being recorded, no modal or bag over the scene; otherwise the key
 * is left for whatever else hears it.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

// Leaving TERRAIN is padMode's: only that it was asked is checked here.
const leaveTerrain = vi.fn()
vi.mock('../../store/padMode', async (importOriginal) => ({ ...(await importOriginal<object>()), leaveTerrain: () => leaveTerrain() }))

import { useCyberspace } from '../../store/useCyberspace'
import { useWalk } from '../../store/useWalk'
import { setTerrainSession, terrainSession, useTerrain } from '../../store/useTerrain'
import { useQuarry } from '../../store/useQuarry'
import { useBlueprints } from '../../store/useBlueprints'
import { useBlueprintTool } from '../../store/useBlueprintTool'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useTeachingList } from '../../store/modeOrder'
import { registerEscape } from '../../hooks/useEscape'
import { setWalkMenuCovering } from '../../store/walkInput'
import { useSmashHold } from '../smashHold'
import { useSurveyHold } from '../surveyHold'
import { chunkKey, chunkOf } from '../../lib/terrain/coords'
import { prizesHereNow, PrizeStrip, TAKE_ALL_CODE } from '../PrizePanel'
import { recordBack, terrainKeys } from '../TerrainView'
import { mount, textOf, type Host } from '../../test/elementRoot'
import type { ToyRow } from '../../lib/blueprint/blueprintDb'

let run = 0
let A = ''
const HEAD = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
const T = () => useTerrain.getState()
const settle = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function openSurveyed(): Promise<void> {
  await T().enter()
  const key = chunkKey(chunkOf(HEAD.x, HEAD.y, HEAD.z, 0))
  if (!terrainSession!.world.slotByKey(key)?.surveyed) await T().survey(key)
  await settle()
}

/** A Quarry Charge prize at the head, or `far` gibsons off along x. */
const charge = (n: number, far = 0n): ToyRow => ({
  rowKey: `${A}/t/q${n}`, owner: A, prize: { type: 'tool', tool: 'quarry-charge', count: 3 },
  name: 'x', maker: 'game', lookup: 'l', at: { x: String(HEAD.x + far), y: String(HEAD.y), z: String(HEAD.z), plane: 0 }, made: 0,
}) as ToyRow

function key(on: EventTarget, code: string, repeat = false): Event {
  const e = new Event('keydown', { cancelable: true })
  Object.assign(e, { code, repeat, metaKey: false, ctrlKey: false, altKey: false })
  on.dispatchEvent(e)
  return e
}

let on: EventTarget
let stop: () => void
/** What reached the listeners after TERRAIN's (useKeyboard's place): TERRAIN takes a key by stopping it. */
let passed: string[]

beforeEach(async () => {
  vi.useRealTimers()
  if (T().active) await T().exit()
  setTerrainSession(null)
  useTerrain.setState({ active: false, loading: false, sheet: false })
  run++
  A = run.toString(16).padStart(64, 'c')
  useWalk.setState({ gravity: false })
  useQuarry.setState({ charges: [], drops: [], owner: '', version: 0, tally: { placed: 0, quarried: 0 } })
  useCyberspace.setState({ identity: { pubkey: A, npub: '' }, position: { ...HEAD }, cursor: { ...HEAD }, anchor: { ...HEAD }, plane: 0, walking: false, spectate: null, exploreIndex: null, transit: null, live: false })
  useBlueprintTool.setState({ capturing: false, open: false })
  leaveTerrain.mockReset()
  on = new EventTarget()
  stop = terrainKeys(on)
  passed = []
  on.addEventListener('keydown', (e) => { passed.push((e as KeyboardEvent).code) })
})
/** A page with nothing in it but what `modal` says: the node test has no DOM, and Esc and the modal check ask the document. */
function fakeDocument(modal = false): () => void {
  const g = globalThis as { document?: unknown }
  const was = g.document
  g.document = { pointerLockElement: null, querySelector: (sel: string) => (modal && sel.includes('aria-modal') ? {} : null) }
  return () => { g.document = was }
}

afterEach(() => { stop(); setWalkMenuCovering(false); useSmashHold.setState({ since: null }); useSurveyHold.setState({ since: null }) })

describe('K: TAKE ALL from the keyboard', () => {
  it('takes every prize here, once, and nothing else hears the key', async () => {
    await openSurveyed()
    useBlueprints.setState({ owner: A, loadedFor: A, toys: [charge(1), charge(2)] })
    expect(prizesHereNow()).toHaveLength(2)
    const charges = T().inventory.charges ?? 0
    const e = key(on, TAKE_ALL_CODE)
    expect(e.defaultPrevented).toBe(true)
    expect(passed).toEqual([])
    await vi.waitFor(() => expect(useBlueprints.getState().toys).toHaveLength(0))
    await vi.waitFor(() => expect(T().inventory.charges).toBe(charges + 6))
    // Held on, its repeats take nothing more, and pass.
    expect(key(on, TAKE_ALL_CODE, true).defaultPrevented).toBe(false)
    expect(passed).toEqual([TAKE_ALL_CODE])
    expect(T().inventory.charges).toBe(charges + 6)
  })

  it('takes only what the strip counts: a prize far off stays', async () => {
    await openSurveyed()
    useBlueprints.setState({ owner: A, loadedFor: A, toys: [charge(1), charge(2, 200n)] })
    expect(prizesHereNow().map((t) => t.rowKey)).toEqual([`${A}/t/q1`])
    key(on, TAKE_ALL_CODE)
    await vi.waitFor(() => expect(useBlueprints.getState().toys.map((t) => t.rowKey)).toEqual([`${A}/t/q2`]))
  })

  it('with nothing here, the key is left alone', async () => {
    await openSurveyed()
    useBlueprints.setState({ owner: A, loadedFor: A, toys: [] })
    const e = key(on, TAKE_ALL_CODE)
    expect(e.defaultPrevented).toBe(false)
    expect(passed).toEqual([TAKE_ALL_CODE])
  })

  it('does nothing while the strip is not there to press, or something covers the scene', async () => {
    await openSurveyed()
    useBlueprints.setState({ owner: A, loadedFor: A, toys: [charge(1)] })
    const refused = (): void => {
      expect(key(on, TAKE_ALL_CODE).defaultPrevented).toBe(false)
      expect(useBlueprints.getState().toys).toHaveLength(1)
    }
    // RECORD holds the strip's slot.
    useBlueprintTool.setState({ capturing: true })
    refused()
    useBlueprintTool.setState({ capturing: false })
    // A SMASH or SURVEY hold hides the strip under its ring.
    useSmashHold.setState({ since: 1 })
    refused()
    useSmashHold.setState({ since: null })
    useSurveyHold.setState({ since: 1 })
    refused()
    useSurveyHold.setState({ since: null })
    // The bag open: TERRAIN's keys stop at I and the slots.
    useTerrain.setState({ sheet: true })
    refused()
    useTerrain.setState({ sheet: false })
    // A phone's menu over the scene.
    setWalkMenuCovering(true)
    refused()
    setWalkMenuCovering(false)
    // A modal (a prize's card, the picker) over the scene: on the Escape stack, or any dialog marked aria-modal.
    const off = registerEscape('modal', () => {})
    refused()
    off()
    const undo = fakeDocument(true)
    try { refused() } finally { undo() }
    // All clear: now it takes.
    expect(key(on, TAKE_ALL_CODE).defaultPrevented).toBe(true)
    await vi.waitFor(() => expect(useBlueprints.getState().toys).toHaveLength(0))
  })
})

describe('the strip prints its keys', () => {
  const button = (all: Host[], label: string): Host => all.find((h) => h.type === 'button' && textOf(h).includes(label))!
  const kbd = (b: Host): Host | undefined => b.children.find((c): c is Host => typeof c !== 'string' && c.type === 'kbd')

  it('TAKE ALL carries K, shown with a mouse only (hidden on a touch screen)', async () => {
    const m = await mount(createElement(PrizeStrip, { here: [charge(1)] }))
    const take = button(m.all(), 'TAKE ALL')
    expect(take.props['aria-keyshortcuts']).toBe('K')
    const k = kbd(take)!
    expect(textOf(k)).toBe('K')
    expect(String(k.props.className)).toContain('terrain-key--desktop')
  })
})

describe('T and Esc while recording a blueprint: BACK', () => {
  it('T ends the recording, opens the blueprint tool again and leaves TERRAIN, as BACK does', () => {
    useBlueprintTool.setState({ capturing: true, open: false })
    const e = key(on, 'KeyT')
    expect(e.defaultPrevented).toBe(true)
    expect(useBlueprintTool.getState().capturing).toBe(false)
    expect(useBlueprintTool.getState().open).toBe(true)
    expect(leaveTerrain).toHaveBeenCalledTimes(1)
  })

  it('not recording, T only leaves TERRAIN on the teaching list: the blueprint tool stays shut', () => {
    // Past the tour T is left to the main keymap and MAIN stays (hooks/__tests__/mainViewKeys.test.tsx).
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
    try {
      const e = key(on, 'KeyT')
      expect(e.defaultPrevented).toBe(true)
      expect(useBlueprintTool.getState().open).toBe(false)
      expect(leaveTerrain).toHaveBeenCalledTimes(1)
    } finally {
      useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false })
    }
  })

  it('not recording, past the tour T is not TERRAIN\'s: left to the main keymap (SAVED), nothing left, the tool stays shut', () => {
    const e = key(on, 'KeyT')
    expect(e.defaultPrevented).toBe(false)
    expect(useBlueprintTool.getState().open).toBe(false)
    expect(leaveTerrain).not.toHaveBeenCalled()
  })

  it('Esc, with the mouse free and nothing open, is BACK too', () => {
    useBlueprintTool.setState({ capturing: true, open: false })
    const undo = fakeDocument()
    try {
      const e = key(on, 'Escape')
      expect(e.defaultPrevented).toBe(true)
    } finally { undo() }
    expect(useBlueprintTool.getState()).toMatchObject({ capturing: false, open: true })
    expect(leaveTerrain).toHaveBeenCalledTimes(1)
  })

  it('recordBack, the strip BACK button\'s act, ends the recording, opens the tool and leaves', () => {
    useBlueprintTool.setState({ capturing: true, open: false })
    recordBack()
    expect(useBlueprintTool.getState()).toMatchObject({ capturing: false, open: true })
    expect(leaveTerrain).toHaveBeenCalledTimes(1)
  })
})

describe('leaving TERRAIN another way ends a recording', () => {
  it('the mode button or the ring (useTerrain exit) leaves no RECORD strip for the next visit', async () => {
    await openSurveyed()
    useBlueprintTool.setState({ capturing: true, open: false })
    await T().exit()
    expect(useBlueprintTool.getState().capturing).toBe(false)
    // Nothing reopens: only BACK, T or Esc go back to the tool.
    expect(useBlueprintTool.getState().open).toBe(false)
  })
})
