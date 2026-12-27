/**
 * buildKeys.test.tsx - BUILD's keys (owner, 2026-12-03), through the real
 * keyboard path (hooks/useKeyboard.ts) on a stand-in window:
 *
 * - Z in BUILD turns what is lined up a quarter about Y, as the TURN card's
 *   Y button: once per press, not for a LIVE LINK, a running hide, HOSAKA's
 *   ask, a portal endpoint being picked, or something with no pose; never
 *   outside BUILD, nor in a field;
 * - Shift with W A S D no longer turns the view in BUILD, nor with a deploy
 *   lined up, and never moves the build cursor; in HOP it no longer turns the
 *   view either, it moves the cursor (owner, 2026-12-01: Shift is WALK's run,
 *   the arrow keys turn the world).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))

import { mount, type Mounted } from '../../test/elementRoot'
import { useKeyboard } from '../useKeyboard'
import { useMenuIsOpen, useMenuOpen } from '../useMenuOpen'
import { usePortalDraft } from '../../store/portalDraft'
import { turnOffered } from '../../store/buildTurnKey'
import { following } from '../../store/followView'
import { useTerrain } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useScan } from '../../store/useScan'
import { useWalk } from '../../store/useWalk'
import { useShards } from '../../store/useShards'
import { useTutorial } from '../../store/useTutorial'
import { useTv } from '../../store/useTv'
import { useWorkshop } from '../../store/useWorkshop'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useNudge } from '../../store/nudge'
import { useToast } from '../../store/useToast'
import { useRoutePlan } from '../../store/routePlan'
import { useRideRun } from '../../store/rideRun'
import { useViewToggle } from '../../store/viewToggle'
import { currentPadMode, watchLastRing } from '../../store/padMode'
import { resetModes, useModes } from '../../store/modeOrder'
import { placeSpawn } from '../../store/fixtures/placeSpawn'

const S = () => useCyberspace.getState()

type Listener = (e: unknown) => void
const listeners = new Map<string, Set<Listener>>()
const target = { tagName: 'CANVAS', closest: () => null }
const field = { tagName: 'INPUT', closest: () => null }
/** A key pressed on `on`, as the browser sends it. */
function press(code: string, on: object = target, mods: { ctrlKey?: boolean; shiftKey?: boolean; metaKey?: boolean; altKey?: boolean } = {}): void {
  const e = { code, key: code.replace(/^Key/, '').toLowerCase(), target: on, repeat: false, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods, preventDefault: () => { e.defaultPrevented = true } }
  for (const f of listeners.get('keydown') ?? []) f(e)
}
const exitPointerLock = vi.fn()
let locked: object | null = null

function Keys(): null { useKeyboard(); return null }
function Menu(): null { useMenuOpen(false); return null }

let mounted: Mounted | null = null
let stopRing: () => void = () => {}

beforeEach(async () => {
  listeners.clear()
  const on = (t: string, f: Listener) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t)!.add(f) }
  const off = (t: string, f: Listener) => { listeners.get(t)?.delete(f) }
  vi.stubGlobal('window', { addEventListener: on, removeEventListener: off })
  exitPointerLock.mockClear()
  locked = null
  vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {}, get pointerLockElement() { return locked }, exitPointerLock: () => { exitPointerLock(); locked = null }, hidden: false })
  stopRing()
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle', deployError: null })
  useWalk.getState().exit()
  useBuilder.getState().exit()
  useScan.getState().exit()
  S().clearFocus()
  useTutorial.setState({ active: false })
  useTv.setState({ on: false })
  useWorkshop.setState({ open: false })
  useNewcomer.setState({ record: { seen: [] } })
  await placeSpawn()
  S().cancel()
  resetModes()
  useModes.setState({ back: null, lastRing: null })
  stopRing = watchLastRing()
  localStorage.removeItem('onosendai:menu-open')
  useMenuIsOpen.setState({ open: false, toggleable: true })
  mounted = await mount(createElement(() => { Keys(); Menu(); return null }))
})

afterEach(async () => {
  await mounted?.unmount()
  mounted = null
  vi.unstubAllGlobals()
})


const pose = (): [number, number, number] => [...useShards.getState().deployTurn] as [number, number, number]
const lineUp = (type: string): void => { useShards.setState({ pending: { type, seed: {} } as never, deployTurn: [0, 0, 0], deployLink: false, deployStatus: 'idle', deployAsk: null }) }

afterEach(() => {
  useShards.setState({ pending: null, deployTurn: [0, 0, 0], deployLink: false, deployStatus: 'idle', deployAsk: null })
  usePortalDraft.setState({ selecting: null })
})

describe('Z in BUILD', () => {
  it('turns a lined-up shard a quarter about Y, once per press, round to 0 after four', () => {
    useBuilder.getState().enter('build') // B is no BUILD key past the tour (mainViewKeys): the placing session, as PLACE opens it
    expect(currentPadMode()).toBe('build')
    lineUp('shard')
    press('KeyZ')
    expect(pose()).toEqual([0, 1, 0])
    // A held Z: its repeats turn nothing more.
    const e = { code: 'KeyZ', key: 'z', target, repeat: true, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault: () => { e.defaultPrevented = true } }
    for (const f of listeners.get('keydown') ?? []) f(e)
    expect(pose()).toEqual([0, 1, 0])
    press('KeyZ'); press('KeyZ'); press('KeyZ')
    expect(pose()).toEqual([0, 0, 0])
  })

  it('turns a chest wearing a model and a seed too; a message, audio or a key have no pose', () => {
    useBuilder.getState().enter('build') // B is no BUILD key past the tour (mainViewKeys): the placing session, as PLACE opens it
    for (const type of ['chest', 'seed']) { lineUp(type); press('KeyZ'); expect(pose()).toEqual([0, 1, 0]) }
    for (const type of ['message', 'audio', 'key']) { lineUp(type); press('KeyZ'); expect(pose()).toEqual([0, 0, 0]) }
  })

  it('not where the TURN card would not answer: a LIVE LINK, a hide running, HOSAKA asking, a portal endpoint being picked', () => {
    const base = { pending: { type: 'shard' } as never, deployLink: false, deployStatus: 'idle' as const, deployAsk: null }
    expect(turnOffered(base, false)).toBe(true)
    expect(turnOffered({ ...base, deployLink: true }, false)).toBe(false)
    expect(turnOffered({ ...base, deployStatus: 'working' }, false)).toBe(false)
    expect(turnOffered({ ...base, deployAsk: { sats: 1, seconds: 1 } as never }, false)).toBe(false)
    expect(turnOffered(base, true)).toBe(false)
    expect(turnOffered({ ...base, pending: null }, false)).toBe(false)
    useBuilder.getState().enter('build') // B is no BUILD key past the tour (mainViewKeys): the placing session, as PLACE opens it
    lineUp('shard')
    useShards.setState({ deployLink: true })
    press('KeyZ')
    expect(pose()).toEqual([0, 0, 0])
  })

  it('nothing outside BUILD, in a field, or with Shift or Ctrl held', () => {
    lineUp('shard')
    // Lining up goes into BUILD; out of it, as a hide's own end can leave the bar up.
    useBuilder.setState({ active: false })
    expect(currentPadMode()).not.toBe('build')
    press('KeyZ')
    expect(pose()).toEqual([0, 0, 0])
    useBuilder.getState().enter('build') // B is no BUILD key past the tour (mainViewKeys): the placing session, as PLACE opens it
    lineUp('shard')
    press('KeyZ', field)
    press('KeyZ', target, { shiftKey: true })
    press('KeyZ', target, { ctrlKey: true })
    expect(pose()).toEqual([0, 0, 0])
  })
})

// Owner, 2026-12-10: "in VIEW mode, Z toggles the NUDGE panel open and closed". Z stays GRAVITY in MAIN's walk and
// TURN in BUILD and a placing session.
describe('Z in VIEW', () => {
  const open = (): boolean => useNudge.getState().open
  beforeEach(() => { useNudge.setState({ open: false }) })

  it('opens NUDGE\'s arrows and shuts them, once per press', () => {
    S().viewHere()
    press('KeyZ')
    expect(open()).toBe(true)
    // A held Z: its repeats switch nothing more.
    const e = { code: 'KeyZ', key: 'z', target, repeat: true, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault: () => { e.defaultPrevented = true } }
    for (const f of listeners.get('keydown') ?? []) f(e)
    expect(open()).toBe(true)
    expect(e.defaultPrevented).toBe(true)
    press('KeyZ')
    expect(open()).toBe(false)
  })

  it('in SCAN on VIEW too, where NUDGE stands', () => {
    S().viewHere()
    useScan.getState().enter()
    press('KeyZ')
    expect(open()).toBe(true)
  })

  it('nothing with Shift, Ctrl, Cmd or Alt held, in a field, or outside VIEW', () => {
    S().viewHere()
    press('KeyZ', target, { shiftKey: true })
    press('KeyZ', target, { ctrlKey: true })
    press('KeyZ', target, { metaKey: true })
    press('KeyZ', target, { altKey: true })
    press('KeyZ', field)
    expect(open()).toBe(false)
    S().clearFocus()
    press('KeyZ')
    expect(open()).toBe(false)
  })

  it('is still GRAVITY while walking in MAIN, and NUDGE stays shut', () => {
    useWalk.getState().enter()
    useToast.getState().dismiss()
    press('KeyZ')
    // GRAVITY's own answer (over nothing it goes straight off again: walkGravityVoid.test.ts).
    expect(useToast.getState().toast?.label).toMatch(/^GRAVITY/)
    expect(open()).toBe(false)
  })

  it('still turns what a placing session in VIEW lines up, and NUDGE stays shut', () => {
    S().viewHere()
    useBuilder.getState().enter('build')
    lineUp('shard')
    press('KeyZ')
    expect(pose()).toEqual([0, 1, 0])
    expect(open()).toBe(false)
  })

  it('and NUDGE\'s button prints Z, where it printed WASD', () => {
    const src = readFileSync(new URL('../../hud/TouchControls.tsx', import.meta.url), 'utf8')
    expect(src).toContain('<Key desktop>Z</Key>')
    expect(src).not.toContain('<Key desktop>WASD</Key>')
    expect(src).toContain('aria-keyshortcuts="Z"')
  })
})

// Review of #1212: G presses ROUTE where ROUTE stands; V and Tab press RECALL where RECALL stands in VIEW's slot.
describe('G, V and Tab in VIEW', () => {
  const route = (): boolean => useRoutePlan.getState().on
  beforeEach(() => { useRoutePlan.setState({ on: false }); useViewToggle.setState({ fromMain: true }) })
  afterEach(() => { useRoutePlan.setState({ on: false }) })
  const away = (): void => { useCyberspace.setState({ cursor: { ...S().position, x: S().position.x + 5n } }) }

  it('G turns ROUTE on and off with a hop lined up, once per press; nothing with the cursor home, Shift or outside VIEW', () => {
    S().viewHere()
    press('KeyG')
    expect(route()).toBe(false)
    away()
    press('KeyG')
    expect(route()).toBe(true)
    const e = { code: 'KeyG', key: 'g', target, repeat: true, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault: () => { e.defaultPrevented = true } }
    for (const f of listeners.get('keydown') ?? []) f(e)
    expect(route()).toBe(true)
    press('KeyG', target, { shiftKey: true })
    press('KeyG', target, { ctrlKey: true })
    press('KeyG', field)
    expect(route()).toBe(true)
    press('KeyG')
    expect(route()).toBe(false)
    S().clearFocus()
    press('KeyG')
    expect(route()).toBe(false)
  })

  it('G mid-ride does nothing: ROUTE is hidden until the ride lands, and its key with it', () => {
    S().viewHere()
    away()
    useRideRun.setState({ progress: { done: 1, total: 9, etaMs: null, price: null } })
    try {
      press('KeyG')
      expect(route()).toBe(false)
    } finally { useRideRun.setState({ progress: null }) }
    press('KeyG')
    expect(route()).toBe(true)
  })

  it('V and Tab mid-hop with the cursor away do nothing: STOP is the button\'s own press (review 2 of #1212)', () => {
    for (const code of ['KeyV', 'Tab']) {
      S().viewHere()
      useViewToggle.setState({ fromMain: true })
      away()
      const cursor = { ...S().cursor }
      useCyberspace.setState({ proof: { ...S().proof, status: 'computing' } })
      const cancel = vi.fn()
      const real = S().cancel
      useCyberspace.setState({ cancel })
      try {
        press(code)
        expect(cancel, code).not.toHaveBeenCalled()
        expect(S().viewing(), code).toBe(true)
        expect(S().cursor).toEqual(cursor)
        expect(S().proof.status).toBe('computing')
      } finally {
        useCyberspace.setState({ cancel: real, proof: { ...S().proof, status: 'idle' } })
      }
    }
  })

  it('V and Tab in a free VIEW are RECALL: the cursor off your avatar, home first and VIEW stays (owner, 2026-12-27); on it, behind you, GO going on (owner, 2026-12-21); again, first person', () => {
    for (const code of ['KeyV', 'Tab']) for (const off of [true, false]) {
      if (S().walking) useWalk.getState().exit()
      S().clearFocus()
      S().viewHere()
      useViewToggle.setState({ fromMain: true })
      if (off) {
        away()
        press(code)
        expect(S().viewing(), `${code}, the cursor off you`).toBe(true)
        expect(following(), `${code}, the cursor off you`).toBe(false)
        expect(S().cursor).toEqual(S().position)
      }
      press(code)
      expect(S().viewing(), code).toBe(false)
      expect(following(), code).toBe(true)
      expect(S().cursor).toEqual(S().position)
      press(code)
      expect(following(), `${code} again`).toBe(false)
      expect(S().walking).toBe(true)
    }
    void useTerrain.getState().exit()
  })
})

describe('Shift with W A S D', () => {
  it('no longer turns the view in HOP (the arrows do, owner 2026-12-01): W and D move the cursor', () => {
    const rotate = vi.fn()
    const moveCursor = vi.fn()
    const real = { rotate: S().rotate, moveCursor: S().moveCursor }
    useCyberspace.setState({ rotate, moveCursor })
    try {
      press('KeyW', target, { shiftKey: true })
      press('KeyD', target, { shiftKey: true })
      expect(rotate).not.toHaveBeenCalled()
      expect(moveCursor).toHaveBeenCalledTimes(2)
    } finally { useCyberspace.setState(real) }
  })

  it('never in BUILD, with or without something lined up, and never moves the build cursor instead', () => {
    const rotate = vi.fn()
    const moveCursor = vi.fn()
    const real = { rotate: S().rotate, moveCursor: S().moveCursor }
    useCyberspace.setState({ rotate, moveCursor })
    try {
      useBuilder.getState().enter('build') // B is no BUILD key past the tour (mainViewKeys): the placing session, as PLACE opens it
      expect(currentPadMode()).toBe('build')
      for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) press(code, target, { shiftKey: true })
      lineUp('shard')
      for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) press(code, target, { shiftKey: true })
      expect(rotate).not.toHaveBeenCalled()
      expect(moveCursor).not.toHaveBeenCalled()
      // Plain W still moves the build cursor.
      press('KeyW')
      expect(moveCursor).toHaveBeenCalledTimes(1)
    } finally { useCyberspace.setState(real) }
  })
})
