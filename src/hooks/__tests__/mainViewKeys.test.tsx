/**
 * mainViewKeys.test.tsx - the keys once there are only MAIN and VIEW (owner, 2026-12-03; PROPOSAL-v2.md 8 phases 6
 * and 7): Space held in VIEW is HOP HERE and its release lets go; N opens VIEW with SCAN on from MAIN and turns the
 * visor off and on in VIEW; VIEW again (V, Tab, the lit VIEW) from SCAN goes to MAIN; H, B and Y answer once with
 * where the thing went and change no mode (H opens VIEW from MAIN, where HOP HERE is), from any mode the pad is in; T is
 * no mode key past the tour (it is to open SAVED) and changes nothing in MAIN or VIEW.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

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
import { registerEscape } from '../useEscape'
import { useMenuIsOpen } from '../useMenuOpen'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useScan } from '../../store/useScan'
import { useWalk } from '../../store/useWalk'
import { useShards } from '../../store/useShards'
import { useTutorial } from '../../store/useTutorial'
import { useTv } from '../../store/useTv'
import { useWorkshop } from '../../store/useWorkshop'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { currentPadMode, enterTerrainMode, switchMode } from '../../store/padMode'
import { MAIN_VIEW_MODES, customModesApply, effectiveModes, resetModes } from '../../store/modeOrder'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { useToast } from '../../store/useToast'
import { OLD_KEY_ANSWERS, pressView, toggleScanVisor } from '../../store/viewToggle'
import { resetHopHold, useHopHold } from '../../store/hopHold'
import { moveDirection } from '../../lib/moves'
import { terrainKeys } from '../../terrain/TerrainView'

const S = () => useCyberspace.getState()

type Listener = (e: unknown) => void
const listeners = new Map<string, Set<Listener>>()
const target = { tagName: 'CANVAS', closest: () => null }
function fire(type: string, code: string, repeat = false): void {
  const e = { code, key: code.replace(/^Key/, '').toLowerCase(), target, repeat, defaultPrevented: false, stopped: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault: () => { e.defaultPrevented = true }, stopImmediatePropagation: () => { e.stopped = true }, stopPropagation: () => { e.stopped = true } }
  // Capture listeners (TERRAIN's own keys, terrainKeys) hear it first, as on the window.
  for (const f of [...(listeners.get(`${type}:capture`) ?? []), ...(listeners.get(type) ?? [])]) { if (e.stopped) return; f(e) }
}
const phase = (t: string, o?: unknown): string => (o === true || (typeof o === 'object' && o !== null && (o as { capture?: boolean }).capture) ? `${t}:capture` : t)
const press = (code: string): void => fire('keydown', code)

function Keys(): null { useKeyboard(); return null }
let mounted: Mounted | null = null

beforeEach(async () => {
  listeners.clear()
  const on = (t: string, f: Listener, o?: unknown) => { const k = phase(t, o); if (!listeners.has(k)) listeners.set(k, new Set()); listeners.get(k)!.add(f) }
  const off = (t: string, f: Listener, o?: unknown) => { listeners.get(phase(t, o))?.delete(f) }
  vi.stubGlobal('window', { addEventListener: on, removeEventListener: off })
  vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {}, querySelector: () => null, pointerLockElement: null, exitPointerLock: () => {}, hidden: false })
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
  resetHopHold()
  useToast.setState({ toast: null })
  useMenuIsOpen.setState({ open: false, toggleable: true })
  mounted = await mount(createElement(() => { Keys(); return null }))
})

afterEach(async () => {
  await mounted?.unmount()
  mounted = null
  resetHopHold()
  vi.unstubAllGlobals()
})

/** Into MAIN (TERRAIN), as a player past the tour starts. */
function inMain(): void {
  expect(customModesApply()).toBe(true)
  enterTerrainMode()
  expect(currentPadMode()).toBe('terrain')
}

describe('the pad: only MAIN and VIEW', () => {
  it('the list is MAIN first and VIEW beside it, every other mode off, whatever a player kept in MODES', () => {
    expect(effectiveModes()).toBe(MAIN_VIEW_MODES)
    expect(MAIN_VIEW_MODES.order.slice(0, 2)).toEqual(['view', 'terrain'])
    expect(MAIN_VIEW_MODES.off).toEqual(['hop', 'walk', 'build', 'scan'])
  })
})

describe('Space held in VIEW: HOP HERE', () => {
  it('a press starts the hold, the release lets go, a held key starts nothing twice', () => {
    inMain()
    press('KeyV')
    expect(currentPadMode()).toBe('view')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    press('Space')
    expect(useHopHold.getState().phase).toBe('holding')
    const at = useHopHold.getState().startedAt
    fire('keydown', 'Space', true)
    expect(useHopHold.getState().startedAt).toBe(at)
    fire('keyup', 'Space')
    expect(useHopHold.getState().phase).toBeNull()
  })

  it('nothing while a dialog or sheet is over the scene, or under NO HUD (review of #1093)', () => {
    inMain()
    press('KeyV')
    S().moveCursor(moveDirection(S().axes(), 'right'))
    const off = registerEscape('modal', () => {})
    press('Space')
    expect(useHopHold.getState().phase).toBeNull()
    off()
    const doc = document as unknown as { querySelector: (q: string) => unknown }
    doc.querySelector = (q: string) => (q.includes('.app--nohud') ? {} : null)
    press('Space')
    expect(useHopHold.getState().phase).toBeNull()
    doc.querySelector = () => null
    press('Space')
    expect(useHopHold.getState().phase).toBe('holding')
    fire('keyup', 'Space')
  })

  it('on your avatar: the reason, and nothing held', () => {
    inMain()
    press('KeyV')
    press('Space')
    expect(useHopHold.getState()).toMatchObject({ phase: 'refused', refusal: 'home' })
  })
})

describe('N: SCAN, a visor of VIEW\'s', () => {
  it('from MAIN opens VIEW with SCAN on; in VIEW turns it off and on; VIEW again from SCAN is MAIN', () => {
    inMain()
    press('KeyN')
    expect(currentPadMode()).toBe('scan')
    expect(S().viewing()).toBe(true)
    press('KeyN')
    expect(currentPadMode()).toBe('view')
    press('KeyN')
    expect(currentPadMode()).toBe('scan')
    press('KeyV')
    expect(currentPadMode()).toBe('terrain')
    expect(useScan.getState().active).toBe(false)
  })

  it('Tab and the lit VIEW from SCAN go to MAIN too', () => {
    inMain()
    toggleScanVisor()
    expect(currentPadMode()).toBe('scan')
    press('Tab')
    expect(currentPadMode()).toBe('terrain')
    toggleScanVisor()
    expect(pressView()).toBe('terrain')
  })
})

describe('H, B, Y: an answer, once', () => {
  it.each([['KeyB', 'terrain'], ['KeyY', 'terrain']])('%s in MAIN answers and stays in MAIN', (code, mode) => {
    inMain()
    press(code)
    expect(currentPadMode()).toBe(mode)
    expect(useToast.getState().toast?.label).toBe(OLD_KEY_ANSWERS[code].label)
  })

  it('H in MAIN opens VIEW, where HOP HERE is, and says to hold Space', () => {
    inMain()
    press('KeyH')
    expect(currentPadMode()).toBe('view')
    expect(useToast.getState().toast?.label).toBe(OLD_KEY_ANSWERS.KeyH.label)
  })

  it('in VIEW: H, B and Y answer and VIEW stays; T changes nothing and says nothing', () => {
    inMain()
    press('KeyV')
    for (const code of ['KeyH', 'KeyB', 'KeyY']) {
      useToast.setState({ toast: null })
      press(code)
      expect(currentPadMode()).toBe('view')
      expect(useToast.getState().toast?.label).toBe(OLD_KEY_ANSWERS[code].label)
    }
    useToast.setState({ toast: null })
    press('KeyT')
    expect(currentPadMode()).toBe('view')
    expect(useToast.getState().toast).toBeNull()
  })

  it('T in MAIN: no answer and no mode change (T is to open SAVED); the old TERRAIN answer is gone', () => {
    inMain()
    press('KeyT')
    expect(currentPadMode()).toBe('terrain')
    expect(useToast.getState().toast).toBeNull()
    expect(OLD_KEY_ANSWERS.KeyT).toBeUndefined()
  })

  // The owner, 2026-12-03: "all the keyboard shortcuts still activate them". Whatever mode the pad is caught in (the
  // old HOP for a moment, WALK left by a portal, a BUILD from before the tour ended), no key past the tour opens HOP,
  // BUILD, SCAN or WALK as a mode.
  it.each([
    ['the old HOP', () => { /* placeSpawn leaves HOP at your head */ }, 'hop'],
    ['WALK', () => { useWalk.getState().enter() }, 'walk'],
    ['a BUILD from before', () => { useBuilder.setState({ active: true, quiet: false }) }, 'build'],
  ] as const)('from %s: B, N, H and Y never open an old mode', (_name, into, mode) => {
    into()
    expect(currentPadMode()).toBe(mode)
    for (const code of ['KeyB', 'KeyN', 'KeyH', 'KeyY']) {
      press(code)
      const now = currentPadMode()
      expect(['terrain', 'view', mode], `${code} from ${mode} went to ${now}`).toContain(now)
      expect(useBuilder.getState().active && !useBuilder.getState().quiet && mode !== 'build').toBe(false)
      expect(useScan.getState().active).toBe(false)
    }
  })

  it('T from the old HOP or WALK is MAIN', () => {
    press('KeyT')
    expect(currentPadMode()).toBe('terrain')
  })

  it('a held key answers once', () => {
    inMain()
    press('KeyB')
    useToast.setState({ toast: null })
    fire('keydown', 'KeyB', true)
    expect(useToast.getState().toast).toBeNull()
  })

  it('the answers are plain words with no em dash', () => {
    for (const a of Object.values(OLD_KEY_ANSWERS)) expect(`${a.label} ${a.meta}`).not.toMatch(/\u2014/)
  })
})

describe('TERRAIN\'s own keys in MAIN (terrainKeys): T and Escape never leave MAIN', () => {
  // Review of #1093: TERRAIN's handler hears T and Escape first (capture), and its way back (leaveTerrain) went to
  // the old HOP, where Space committed on a tap. Past the tour T is left to the rest (it is to open SAVED) and Escape
  // stays in MAIN.
  it('T is not taken by TERRAIN past the tour: MAIN stays, nothing is said', () => {
    inMain()
    const stop = terrainKeys(window as unknown as EventTarget)
    try {
      press('KeyT')
      expect(currentPadMode()).toBe('terrain')
      expect(useToast.getState().toast).toBeNull()
      fire('keydown', 'KeyT', true)
      expect(currentPadMode()).toBe('terrain')
    } finally { stop() }
  })

  it('Escape with nothing to close stays in MAIN, with no answer and no HOP', () => {
    inMain()
    const stop = terrainKeys(window as unknown as EventTarget)
    try {
      press('Escape')
      press('Escape')
      expect(currentPadMode()).toBe('terrain')
      expect(useToast.getState().toast).toBeNull()
    } finally { stop() }
  })
})

describe('MAIN reached another way', () => {
  it('switchMode still lands where it is asked (the tour and /demo keep their list)', () => {
    switchMode('view')
    expect(currentPadMode()).toBe('view')
  })
})
