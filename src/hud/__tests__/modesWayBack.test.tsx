/**
 * modesWayBack.test.tsx - the pad's way back names where it goes, and goes
 * there (store/padMode.ts wayBack, hud/TouchControls.tsx; owner, 2026-11-30:
 * "in MODES, WALK is my toggle, TERRAIN is my default, and HOP is the third
 * active ... Switching to WALK during TERRAIN replaces TERRAIN with HOP ...
 * If I turn off HOP and move VIEW to the third position, going into WALK
 * still puts HOP into my default slot, not VIEW").
 *
 * - TERRAIN the default mode and WALK the toggle: the pad starts WALK and
 *   TERRAIN, and in and out of WALK keeps TERRAIN, every way out (the lit
 *   WALK, the dim mode button, X);
 * - a mode switched off never shows as the way back;
 * - where VIEW sits in the ring changes nothing;
 * - for every toggle, every default mode and every ring mode it is pressed
 *   from, with every mode on and with HOP off, the dim mode button's word is
 *   the mode its press goes to, and that is the mode the toggle was pressed
 *   from.
 */

import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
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
  ;(globalThis as { window?: unknown }).window ??= globalThis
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
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { TouchControls } from '../TouchControls'
import { samePosition, useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useScan } from '../../store/useScan'
import { useWalk } from '../../store/useWalk'
import { useShards } from '../../store/useShards'
import { useTerrain } from '../../store/useTerrain'
import { currentPadMode, hotkeyMode, recall, switchMode, watchLastRing } from '../../store/padMode'
import { useTeachingList, modeRoles, resetModes, setModeOn, updateModes, useModes, type ModeId, type ModeSettings } from '../../store/modeOrder'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { notePadMode, pressView, useViewToggle, viewKey } from '../../store/viewToggle'
import { TerrainDock } from '../../terrain/TerrainDock'
import { FocusBar } from '../FocusBar'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { buildPointer, buildStage, type BuildFacts } from '../../tutorial/buildRoute'

const S = () => useCyberspace.getState()

type El = ReactElement<Record<string, unknown> & { className?: string; children?: ReactNode }>

/** Every element the pad draws, its hooks run inside a render. */
function pad(): El[] {
  let out: ReactNode = null
  renderToString(createElement(() => { out = TouchControls(); return null }))
  const all: El[] = []
  const walk = (n: ReactNode): void => {
    if (Array.isArray(n)) { n.forEach(walk); return }
    if (!isValidElement(n)) return
    all.push(n as El)
    walk((n as El).props.children)
  }
  walk(out)
  return all
}
const has = (el: El, cls: string): boolean => (el.props.className ?? '').split(' ').includes(cls)
const press = (b: El): void => { (b.props.onPointerDown as (e: unknown) => void)({ preventDefault: () => {}, stopPropagation: () => {} }) }
const ALL: readonly ModeId[] = ['hop', 'walk', 'terrain', 'view', 'build', 'scan']

/** The mode button in a VIEW opened from MAIN, where MAIN's HOP stood. */
/** Any mode button in VIEW's row besides the lit VIEW (the onward HOP/BUILD/SCAN button there was taken out, #1092). */
const otherModeButton = (): El | undefined => pad().find((x) => x.type === 'button' && /\btouchops__commit is-(hop|build|scan|walk)\b/.test(String(x.props.className ?? '')))

/** The commit slot's mode button: its mode, and whether it is lit. */
function modeButton(): { el: El; mode: ModeId; lit: boolean } {
  const el = pad().find((x) => x.type === 'button' && has(x, 'touchops__commit') && String(x.key ?? '').startsWith('mode-'))
  if (!el) throw new Error('no mode button')
  const mode = ALL.find((m) => has(el, `is-${m}`))
  if (!mode) throw new Error(`no mode on ${el.props.className}`)
  return { el, mode, lit: has(el, 'is-on') }
}

/** Every title the pad's buttons carry. */
const titles = (): string[] => pad().filter((x) => x.type === 'button').map((x) => String(x.props.title ?? ''))

/** Keep a list: the toggle slot's mode, then the ring, the default mode first. */
function setList(order: ModeId[], off: ModeId[] = []): void {
  updateModes((): ModeSettings => {
    let s: ModeSettings = { order, off: [] }
    for (const id of off) s = setModeOn(s, id, false)
    return s
  })
}

let stopRing: () => void = () => {}

beforeEach(async () => {
  stopRing()
  if (useTerrain.getState().active) await useTerrain.getState().exit()
  useWalk.getState().setGravity(false)
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle' })
  useWalk.getState().exit()
  useBuilder.getState().exit()
  useScan.getState().exit()
  S().clearFocus()
  await placeSpawn()
  S().cancel()
  useCyberspace.setState({ scaleExp: 0 })
  resetModes()
  useModes.setState({ back: null, lastRing: null })
  useTerrain.setState({ from: 'hop' })
  stopRing = watchLastRing()
  expect(currentPadMode()).toBe('hop')
})

/**
 * The mode list is gone (owner, 2026-12-03: "There is only MAIN and VIEW and every mode folds into these"; PROPOSAL-v2.md
 * phase 5): the toggle, the ring and the way back through them were this file's subject before; a list a player kept
 * is not read any more, so none of them shows.
 */
describe('a list kept in MODES is no longer read', () => {
  it.each([
    ['WALK the toggle, TERRAIN first', ['walk', 'terrain', 'hop', 'view', 'build', 'scan']],
    ['HOP the toggle, BUILD first', ['hop', 'build', 'walk', 'terrain', 'view', 'scan']],
  ] as Array<[string, ModeId[]]>)('%s: MAIN, VIEW beside it, no toggle and no ring', (_name, order) => {
    setList(order, [])
    expect(modeRoles()).toMatchObject({ start: 'terrain', second: 'view', ring: ['terrain'] })
    switchMode('terrain')
    expect(pressView()).toBe('view')
    // In VIEW: the lit VIEW and HOP HERE, no toggle (WALK or another mode) and no ring's mode button.
    expect(pad().some((x) => x.type === 'button' && (has(x, 'touchops__walk') || has(x, 'touchops__second')))).toBe(false)
    expect(otherModeButton()).toBeUndefined()
  })
})

describe('a VIEW reached any way: its lit VIEW is MAIN by touch (review of #1092)', () => {
  it.each([['the ring', ['hop', 'view', 'terrain', 'walk', 'build', 'scan']], ['VIEW the toggle', ['view', 'hop', 'terrain', 'walk', 'build', 'scan']]] as Array<[string, ModeId[]]>)('%s', (_name, order) => {
    setList(order, [])
    switchMode('view')
    expect(currentPadMode()).toBe('view')
    const lit = pad().find((x) => x.type === 'button' && has(x, 'is-view') && has(x, 'is-on'))
    expect(lit).toBeDefined()
    expect(otherModeButton()).toBeUndefined()
    press(lit!)
    expect(currentPadMode()).toBe('terrain')
  })
})

describe('MAIN\'s VIEW button (owner, 2026-12-03: the decluttered layout; store/viewToggle.ts)', () => {
  beforeEach(() => { useViewToggle.setState({ fromMain: false, terrainFrom: null }) })

  it.each([
    ['the owner\'s list (VIEW off)', ['walk', 'terrain', 'hop', 'view', 'build', 'scan'] as ModeId[], ['view', 'build', 'scan'] as ModeId[]],
    ['TERRAIN the toggle (the owner\'s phone)', ['terrain', 'hop', 'view', 'build', 'scan', 'walk'] as ModeId[], [] as ModeId[]],
    ['the default list (VIEW in the ring)', null, [] as ModeId[]],
  ])('%s: the lit VIEW goes back to MAIN in one press; no mode button beside it, HOP HERE in its slot', (_name, order, off) => {
    if (order) setList(order, off)
    switchMode('terrain')
    expect(currentPadMode()).toBe('terrain')
    expect(pressView()).toBe('view')
    expect(useViewToggle.getState().fromMain).toBe(true)
    // VIEW, lit, says it goes back to MAIN.
    expect(modeButton()).toMatchObject({ mode: 'view', lit: true })
    expect(String(modeButton().el.props.title)).toContain('Press to go back to MAIN')
    // Owner, 2026-12-03: "There is only MAIN and VIEW and every mode folds into these": no mode button, the slot kept.
    expect(otherModeButton()).toBeUndefined()
    // The slot #1092 held is HOP HERE now (press and hold; store/hopHold.ts).
    const hopHere = pad().filter((x) => x.type === 'button' && has(x, 'touchops__hop'))
    expect(hopHere).toHaveLength(1)
    expect(hopHere[0].props['aria-label']).toBe('Hop here: press and hold')
    expect(pad().filter((x) => x.type === 'button').map((x) => String(x.props['aria-label'] ?? x.props.title ?? '')).some((w) => /^(HOP|BUILD|SCAN|WALK)\b/.test(w))).toBe(false)
    // No TERRAIN button beside them (owner: "there's two terrain buttons... Those can be eliminated").
    expect(pad().some((x) => x.type === 'button' && has(x, 'touchops__second') && has(x, 'is-terrain'))).toBe(false)
    expect(titles().some((t) => t.includes('TERRAIN (BACK)') || t.startsWith('Leave VIEW'))).toBe(false)
    // One press of the lit VIEW: MAIN, every time.
    for (let k = 0; k < 3; k++) {
      press(modeButton().el)
      expect(currentPadMode()).toBe('terrain')
      expect(useViewToggle.getState().fromMain).toBe(false)
      expect(pressView()).toBe('view')
    }
  })

  it('going back to MAIN keeps the mode TERRAIN was entered from', () => {
    // BUILD is no mode past the tour (store/placeSession.ts): WALK is one TERRAIN can still be entered from.
    setList(['walk', 'view', 'terrain', 'hop', 'build', 'scan'], ['terrain'])
    switchMode('walk')
    switchMode('terrain')
    expect(useTerrain.getState().from).toBe('walk')
    pressView()
    press(modeButton().el)
    expect(currentPadMode()).toBe('terrain')
    expect(useTerrain.getState().from).toBe('walk')
  })

  it('V: from MAIN into VIEW, remembered; in that VIEW back to MAIN, one press each time', () => {
    switchMode('terrain')
    for (let k = 0; k < 3; k++) {
      viewKey(hotkeyMode)
      expect(currentPadMode()).toBe('view')
      expect(useViewToggle.getState().fromMain).toBe(true)
      viewKey(hotkeyMode)
      expect(currentPadMode()).toBe('terrain')
      expect(useViewToggle.getState().fromMain).toBe(false)
    }
    // A VIEW of the ring's: V goes back to MAIN there too (owner, 2026-12-03: "pressing VIEW again always returns to MAIN").
    switchMode('hop')
    switchMode('view')
    expect(useViewToggle.getState().fromMain).toBe(false)
    viewKey(hotkeyMode)
    expect(currentPadMode()).toBe('terrain')
    // Where MAIN will not open (the teaching list), V in a VIEW changes nothing.
    switchMode('hop')
    switchMode('view')
    useNewcomer.setState({ record: { stage: 'newcomer', seen: [] } }); useTeachingList.setState({ on: true })
    try {
      viewKey(hotkeyMode)
      expect(currentPadMode()).toBe('view')
    } finally { useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false }) }
  })

  it('no VIEWING A COORD / RETURN TO AVATAR chip in any VIEW (owner, 2026-12-03: "it changes the mode")', () => {
    const bar = (): string => renderToString(createElement(FocusBar))
    switchMode('terrain')
    pressView()
    expect(currentPadMode()).toBe('view')
    expect(bar()).toBe('')
    // RECALL off your avatar brings the cursor home still in VIEW: no mode change.
    S().moveCursor({ axis: 'x', dir: 1 })
    expect(samePosition(S().cursor, S().position)).toBe(false)
    recall()
    expect(currentPadMode()).toBe('view')
    expect(samePosition(S().cursor, S().position)).toBe(true)
    // Back to MAIN and into a VIEW of the ring's: no chip there either.
    press(modeButton().el)
    expect(currentPadMode()).toBe('terrain')
    switchMode('hop')
    switchMode('view')
    expect(useViewToggle.getState().fromMain).toBe(false)
    expect(currentPadMode()).toBe('view')
    expect(bar()).toBe('')
  })

  it('a VIEW reached any other way has no mode button beside VIEW, and leaving VIEW for another mode forgets MAIN', () => {
    switchMode('view')
    expect(currentPadMode()).toBe('view')
    expect(otherModeButton()).toBeUndefined()
    // Straight from MAIN into VIEW (V as well as the button) remembers MAIN; out to anything else forgets it.
    notePadMode('terrain', 'view')
    expect(useViewToggle.getState().fromMain).toBe(true)
    notePadMode('view', 'hop')
    expect(useViewToggle.getState().fromMain).toBe(false)
    notePadMode('hop', 'view')
    expect(useViewToggle.getState().fromMain).toBe(false)
    // Pressed outside MAIN and a VIEW from MAIN, the button changes nothing.
    switchMode('hop')
    expect(pressView()).toBe('hop')
  })

})

/** MAIN's bottom row, its parts drawn too (each is its own small component), every element it draws. */
function dock(): El[] {
  const all: El[] = []
  renderToString(createElement(() => {
    const walk = (n: ReactNode): void => {
      if (Array.isArray(n)) { n.forEach(walk); return }
      if (!isValidElement(n)) return
      const el = n as El
      if (typeof el.type === 'function') { walk((el.type as (p: unknown) => ReactNode)(el.props)); return }
      all.push(el)
      walk(el.props.children)
    }
    walk(TerrainDock())
    return null
  }))
  return all
}

/**
 * What a phone with no keyboard can press to change mode: in MAIN only the bottom row (the pad's mode block is
 * CSS-hidden there, styles.css), elsewhere the pad's mode block (the toggle, the mode button, and in a VIEW opened from
 * MAIN the mode button beside the lit VIEW).
 */
function touchable(): Array<{ id: string; el: El }> {
  const els = currentPadMode() === 'terrain'
    ? dock().filter((x) => x.type === 'button' && has(x, 'terraindock__btn--view'))
    : pad().filter((x) => x.type === 'button' && (has(x, 'touchops__back') || has(x, 'touchops__walk') || has(x, 'touchops__second')
      || (has(x, 'touchops__commit') && String(x.key ?? '').startsWith('mode-'))))
  return els.filter((el) => !el.props.disabled).map((el) => ({ id: String(el.key ?? el.props.className), el }))
}

describe('MAIN by touch alone (owner, 2026-12-03: "There is only MAIN and VIEW"): VIEW from TERRAIN and back, no mode button on to BUILD or SCAN', () => {
  const LISTS: Array<[string, ModeId[] | null, ModeId[]]> = [
    ['the default list', null, []],
    ['the owner\'s list (WALK the toggle, TERRAIN, HOP, the rest off)', ['walk', 'terrain', 'hop', 'view', 'build', 'scan'], ['view', 'build', 'scan']],
    ['TERRAIN the toggle (the owner\'s phone)', ['terrain', 'hop', 'view', 'build', 'scan', 'walk'], []],
    ['TERRAIN the toggle, VIEW off', ['terrain', 'hop', 'view', 'build', 'scan', 'walk'], ['view']],
  ]

  /** From TERRAIN with `list`, the presses `path` (ids from touchable()) made in turn. False when one is not there. */
  async function replay(order: ModeId[] | null, off: ModeId[], path: string[]): Promise<boolean> {
    stopRing()
    if (useTerrain.getState().active) await useTerrain.getState().exit()
    useWalk.getState().exit()
    useBuilder.getState().exit()
    useScan.getState().exit()
    S().clearFocus()
    S().cancel()
    resetModes()
    useModes.setState({ back: null, lastRing: null })
    useTerrain.setState({ from: 'hop' })
    useViewToggle.setState({ fromMain: false, terrainFrom: null })
    stopRing = watchLastRing()
    if (order) setList(order, off)
    switchMode('terrain')
    if (currentPadMode() !== 'terrain') throw new Error('TERRAIN would not open')
    for (const id of path) {
      const b = touchable().find((t) => t.id === id)
      if (!b) return false
      press(b.el)
    }
    return true
  }

  /** Every state reachable by touch within `depth` presses: its mode, and the shortest path to it. */
  async function explore(order: ModeId[] | null, off: ModeId[], from: string[], depth: number): Promise<Map<string, string[]>> {
    const found = new Map<string, string[]>()
    const queue: string[][] = [from]
    const seen = new Set<string>()
    while (queue.length) {
      const path = queue.shift()!
      if (!(await replay(order, off, path))) continue
      const state = `${currentPadMode()}|${useViewToggle.getState().fromMain}`
      if (seen.has(state)) continue
      seen.add(state)
      if (!found.has(currentPadMode())) found.set(currentPadMode(), path)
      if (path.length - from.length >= depth) continue
      for (const t of touchable()) queue.push([...path, t.id])
    }
    return found
  }

  it.each(LISTS)('%s', async (_name, order, off) => {
    if (order) setList(order, off)
    const reached = await explore(order, off, [], 6)
    // VIEW from MAIN by touch, and no mode button of this PR's past it: BUILD and SCAN are not reached by touch. (WALK,
    // and HOP past it, still come through the older WALK slot of the pad; phase 5 takes that slot out.)
    expect(reached.has('terrain')).toBe(true)
    expect(reached.has('view')).toBe(true)
    expect(reached.has('build')).toBe(false)
    expect(reached.has('scan')).toBe(false)
    // And from each, back to TERRAIN by touch.
    for (const [mode, path] of reached) {
      if (mode === 'terrain') continue
      const back = await explore(order, off, path, 6)
      expect(back.has('terrain'), `${mode} back to TERRAIN after ${path.join(' > ')}`).toBe(true)
    }
  })

  it('TERRAIN switched off and opened by name: no way back on the row (owner: "The view button is all we need"); VIEW, and no mode button there', () => {
    setList(['walk', 'view', 'terrain', 'hop', 'build', 'scan'], ['terrain'])
    switchMode('terrain')
    expect(currentPadMode()).toBe('terrain')
    expect(dock().some((x) => x.type === 'button' && has(x, 'terraindock__btn--back'))).toBe(false)
    expect(dock().some((x) => has(x, 'terraindock__cell--back'))).toBe(true)
    press(dock().find((x) => x.type === 'button' && has(x, 'terraindock__btn--view'))!)
    expect(currentPadMode()).toBe('view')
    expect(otherModeButton()).toBeUndefined()
    expect(pad().some((x) => x.type === 'button' && has(x, 'touchops__hop'))).toBe(true)
  })

  it('no HOP or other mode button on the row, whatever the list; its two columns kept empty', () => {
    for (const [order, off] of [[null, []], [['terrain', 'hop', 'view', 'build', 'scan', 'walk'], []]] as Array<[ModeId[] | null, ModeId[]]>) {
      if (order) setList(order, off)
      switchMode('terrain')
      const words = dock().filter((x) => x.type === 'button').map((x) => String(x.props['aria-label'] ?? ''))
      expect(words.some((w) => /\b(HOP|BUILD|SCAN|WALK)\b/.test(w))).toBe(false)
      expect(dock().some((x) => has(x, 'terraindock__cell--back'))).toBe(true)
    }
  })
})

describe('the tour\'s build step from TERRAIN (review of #1084 and #1092: no mode button to tap, no B on a phone)', () => {
  const facts: BuildFacts = { menuOpen: false, bagOpen: false, slot: 1, chosen: 1, main: true, view: false, lined: false }

  it('the shard on the hotbar: PLACE in MAIN, PLACE HERE in VIEW; never a mode button', () => {
    switchMode('terrain')
    expect(buildStage(facts)).toBe('place')
    expect(buildPointer('place', 'Trampoline', 1, true).glow).toBe('.terrain-act--place')
    expect(buildStage({ ...facts, main: false, view: true })).toBe('placehere')
    expect(buildPointer('placehere', 'Trampoline', 1, true).glow).toBe('.terrain-placehere')
    for (const st of ['place', 'placehere', 'slot', 'confirm'] as const) expect(buildPointer(st, 'Trampoline', 1, true).glow ?? '').not.toMatch(/touchops__commit|terraindock__btn--back|modebtn/)
  })
})
