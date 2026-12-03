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
import { backOf, currentPadMode, enterWalk, hotkeyMode, recall, switchMode, watchLastRing, type PadMode } from '../../store/padMode'
import { modeRoles, resetModes, setModeOn, updateModes, useModes, type ModeId, type ModeSettings } from '../../store/modeOrder'
import { walkCancel } from '../../hooks/useKeyboard'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { notePadMode, onwardFromView, pressView, useViewToggle, viewKey } from '../../store/viewToggle'
import { TerrainDock } from '../../terrain/TerrainDock'
import { FocusBar } from '../FocusBar'
import { ViewMenu } from '../ViewMenu'
import { BUILD_STAGES, buildStage, type BuildFacts } from '../../tutorial/buildRoute'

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
const onwardButton = (): El | undefined => pad().find((x) => x.type === 'button' && has(x, 'touchops__onward'))

/** The commit slot's mode button: its mode, and whether it is lit. */
function modeButton(): { el: El; mode: ModeId; lit: boolean } {
  const el = pad().find((x) => x.type === 'button' && has(x, 'touchops__commit') && String(x.key ?? '').startsWith('mode-'))
  if (!el) throw new Error('no mode button')
  const mode = ALL.find((m) => has(el, `is-${m}`))
  if (!mode) throw new Error(`no mode on ${el.props.className}`)
  return { el, mode, lit: has(el, 'is-on') }
}

/** RECALL's slot holding the toggle (WALK's own button, or another mode's). */
function toggleButton(): El {
  const el = pad().find((x) => x.type === 'button' && (has(x, 'touchops__walk') || has(x, 'touchops__second')))
  if (!el) throw new Error('no toggle button')
  return el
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

describe('the owner\'s list: WALK the toggle, TERRAIN the default mode, HOP third, the rest off', () => {
  beforeEach(() => {
    setList(['walk', 'terrain', 'hop', 'view', 'build', 'scan'], ['view', 'build', 'scan'])
    // The app starts in the default mode (store/startMode.ts applyStartMode).
    switchMode(modeRoles().start)
    expect(currentPadMode()).toBe('terrain')
  })

  it('the pad shows WALK and TERRAIN', () => {
    expect(has(toggleButton(), 'touchops__walk')).toBe(true)
    const m = modeButton()
    expect(m).toMatchObject({ mode: 'terrain', lit: true })
  })

  it('in and out of WALK by the toggle keeps TERRAIN, every time', () => {
    for (let k = 0; k < 3; k++) {
      press(toggleButton())
      expect(currentPadMode()).toBe('walk')
      // The dim mode button names TERRAIN, never HOP.
      expect(modeButton()).toMatchObject({ mode: 'terrain', lit: false })
      expect(titles().some((t) => /go back to HOP/.test(t))).toBe(false)
      expect(titles()).toContain('Leave WALK and go back to TERRAIN')
      press(toggleButton())
      expect(currentPadMode()).toBe('terrain')
      expect(modeButton()).toMatchObject({ mode: 'terrain', lit: true })
    }
  })

  it('out of WALK by the dim mode button, by X and by Y\'s enterWalk: TERRAIN each time', () => {
    press(toggleButton())
    press(modeButton().el)
    expect(currentPadMode()).toBe('terrain')
    enterWalk()
    expect(currentPadMode()).toBe('walk')
    expect(backOf()).toBe('terrain')
    walkCancel()
    expect(currentPadMode()).toBe('terrain')
  })

  it('TERRAIN keeps its own way back across the walk', () => {
    expect(useTerrain.getState().from).toBe('hop')
    press(toggleButton())
    press(toggleButton())
    expect(useTerrain.getState().from).toBe('hop')
  })

  it('from HOP (the ring\'s next) WALK goes back to HOP, where it was pressed', () => {
    press(modeButton().el)
    expect(currentPadMode()).toBe('hop')
    press(toggleButton())
    expect(modeButton()).toMatchObject({ mode: 'hop', lit: false })
    press(toggleButton())
    expect(currentPadMode()).toBe('hop')
    // The ring goes on to TERRAIN, the default mode.
    press(modeButton().el)
    expect(currentPadMode()).toBe('terrain')
  })
})

describe('a mode switched off never shows as the way back', () => {
  it('HOP off, VIEW third: WALK from TERRAIN names TERRAIN and goes back to it', () => {
    setList(['walk', 'terrain', 'view', 'hop', 'build', 'scan'], ['hop', 'build', 'scan'])
    switchMode('terrain')
    press(toggleButton())
    expect(currentPadMode()).toBe('walk')
    expect(modeButton()).toMatchObject({ mode: 'terrain', lit: false })
    expect(titles().some((t) => /HOP/.test(t))).toBe(false)
    press(toggleButton())
    expect(currentPadMode()).toBe('terrain')
  })

  it('WALK entered from a mode switched off (by its key) names a mode that is on, and goes there', () => {
    setList(['walk', 'terrain', 'view', 'hop', 'build', 'scan'], ['hop', 'build', 'scan'])
    switchMode('build')
    expect(currentPadMode()).toBe('build')
    enterWalk()
    expect(useWalk.getState().from).toBe('build')
    const m = modeButton()
    expect(['terrain', 'view']).toContain(m.mode)
    press(m.el)
    expect(currentPadMode()).toBe(m.mode)
  })

  it('TERRAIN switched off and opened by T from a mode switched off: the way back is on', () => {
    setList(['walk', 'view', 'terrain', 'hop', 'build', 'scan'], ['terrain', 'hop', 'build', 'scan'])
    switchMode('build')
    switchMode('terrain')
    expect(currentPadMode()).toBe('terrain')
    const m = modeButton()
    expect(m).toMatchObject({ mode: 'view', lit: false })
    press(m.el)
    expect(currentPadMode()).toBe('view')
  })
})

describe('where VIEW sits changes nothing', () => {
  for (const order of [['walk', 'terrain', 'hop', 'view'], ['walk', 'terrain', 'view', 'hop'], ['walk', 'view', 'hop', 'terrain']] as ModeId[][]) {
    it(order.join(', '), () => {
      setList([...order, ...ALL.filter((m) => !order.includes(m))], ALL.filter((m) => !order.includes(m)))
      switchMode('terrain')
      press(toggleButton())
      expect(modeButton()).toMatchObject({ mode: 'terrain', lit: false })
      press(toggleButton())
      expect(currentPadMode()).toBe('terrain')
    })
  }
})

describe('the word is the press: every toggle, every default mode, every ring mode pressed from', () => {
  for (const hopOff of [false, true]) {
    for (const toggle of ALL) {
      for (const start of ALL.filter((m) => m !== toggle)) {
        if (hopOff && (toggle === 'hop' || start === 'hop')) continue
        const rest = ALL.filter((m) => m !== toggle && m !== start)
        const off: ModeId[] = hopOff ? ['hop'] : []
        const ring = [start, ...rest].filter((m) => !off.includes(m))
        it(`${toggle.toUpperCase()} the toggle, ${start.toUpperCase()} the default mode${hopOff ? ', HOP off' : ''}`, () => {
          setList([toggle, start, ...rest], off)
          expect(modeRoles()).toMatchObject({ start, second: toggle })
          for (const at of ring) {
            for (const out of ['dim', 'toggle'] as const) {
              switchMode(at)
              expect(currentPadMode()).toBe(at)
              press(toggleButton())
              expect(currentPadMode()).toBe(toggle)
              const m = modeButton()
              expect(m.lit).toBe(false)
              expect(off).not.toContain(m.mode)
              // The word is the mode the toggle was pressed from.
              expect(m.mode).toBe(at)
              press(out === 'dim' ? m.el : toggleButton())
              expect(currentPadMode() as PadMode).toBe(m.mode)
            }
          }
        })
      }
    }
  }
})

describe('MAIN\'s VIEW button (owner, 2026-12-03: the decluttered layout; store/viewToggle.ts)', () => {
  beforeEach(() => { useViewToggle.setState({ fromMain: false, terrainFrom: null }) })

  it.each([
    ['the owner\'s list (VIEW off)', ['walk', 'terrain', 'hop', 'view', 'build', 'scan'] as ModeId[], ['view', 'build', 'scan'] as ModeId[]],
    ['TERRAIN the toggle (the owner\'s phone)', ['terrain', 'hop', 'view', 'build', 'scan', 'walk'] as ModeId[], [] as ModeId[]],
    ['the default list (VIEW in the ring)', null, [] as ModeId[]],
  ])('%s: the lit VIEW goes back to MAIN in one press; HOP stands beside it and switches no mode', (_name, order, off) => {
    if (order) setList(order, off)
    switchMode('terrain')
    expect(currentPadMode()).toBe('terrain')
    expect(pressView()).toBe('view')
    expect(useViewToggle.getState().fromMain).toBe(true)
    // VIEW, lit, says it goes back to TERRAIN; HOP beside it, dim with the cursor on your avatar.
    expect(modeButton()).toMatchObject({ mode: 'view', lit: true })
    expect(String(modeButton().el.props.title)).toContain('Press to go back to TERRAIN')
    const hop = onwardButton()
    expect(hop).toBeDefined()
    expect(has(hop!, 'touchops__hop')).toBe(true)
    expect(hop!.props.children).toBe('HOP')
    expect(hop!.props.disabled).toBe(true)
    // Pressed anyway, nothing changes mode.
    press(hop!)
    expect(currentPadMode()).toBe('view')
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
    // The cursor off your avatar: HOP is lit, names the hop, and the cursor's away state keeps VIEW.
    S().moveCursor({ axis: 'x', dir: 1 })
    const lit = onwardButton()!
    expect(lit.props.disabled).toBe(false)
    expect(has(lit, 'is-armed')).toBe(true)
    expect(String(lit.props.title)).toContain('still in VIEW')
    expect(currentPadMode()).toBe('view')
  })

  it('going back to MAIN keeps the mode TERRAIN was entered from', () => {
    setList(['walk', 'view', 'terrain', 'hop', 'build', 'scan'], ['terrain'])
    switchMode('build')
    switchMode('terrain')
    expect(useTerrain.getState().from).toBe('build')
    pressView()
    press(modeButton().el)
    expect(currentPadMode()).toBe('terrain')
    expect(useTerrain.getState().from).toBe('build')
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
    // A VIEW of the ring's: V stays in it, as before.
    switchMode('view')
    viewKey(hotkeyMode)
    expect(currentPadMode()).toBe('view')
  })

  it('no VIEWING A COORD / RETURN TO AVATAR chip in a VIEW opened from MAIN (owner, 2026-12-03: "it changes the mode"); a ring VIEW keeps it', () => {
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
    // Back to MAIN and into a VIEW of the ring's: the chip as before.
    press(modeButton().el)
    expect(currentPadMode()).toBe('terrain')
    switchMode('hop')
    switchMode('view')
    expect(useViewToggle.getState().fromMain).toBe(false)
    expect(bar()).toContain('RETURN TO AVATAR')
  })

  it('a VIEW reached any other way has HOP too, its lit VIEW going on round the ring, and leaving VIEW for another mode forgets MAIN', () => {
    switchMode('view')
    expect(currentPadMode()).toBe('view')
    expect(has(onwardButton()!, 'touchops__hop')).toBe(true)
    expect(has(modeButton().el, 'is-back')).toBe(false)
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

  it('onward from a VIEW opened from MAIN passes over TERRAIN; TERRAIN only when the ring holds nothing else', () => {
    expect(onwardFromView({ order: ['walk', 'hop', 'terrain', 'view', 'build', 'scan'], off: [] })).toBe('build')
    expect(onwardFromView({ order: ['walk', 'terrain', 'hop', 'view', 'build', 'scan'], off: ['view', 'build', 'scan'] })).toBe('hop')
    expect(onwardFromView({ order: ['walk', 'hop', 'view', 'terrain', 'build', 'scan'], off: ['build', 'scan'] })).toBe('hop')
    expect(onwardFromView({ order: ['walk', 'terrain', 'hop', 'view', 'build', 'scan'], off: ['hop', 'view', 'build', 'scan'] })).toBe('terrain')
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
  // In VIEW the view menu (the compass's) holds BUILD and SCAN (hud/ViewMenu.tsx).
  const menu = currentPadMode() === 'view' ? viewMenu().filter((x) => has(x, 'hyper__btn--build') || has(x, 'hyper__btn--scan')) : []
  return [...els, ...menu].filter((el) => !el.props.disabled).map((el) => ({ id: String(el.key ?? el.props.className), el }))
}

/** The view menu's buttons (hud/ViewMenu.tsx), its hooks run inside a render. */
function viewMenu(): El[] {
  let out: ReactNode = null
  renderToString(createElement(() => { out = ViewMenu({ onClose: () => {} }); return null }))
  const all: El[] = []
  const walk = (n: ReactNode): void => {
    if (Array.isArray(n)) { n.forEach(walk); return }
    if (!isValidElement(n)) return
    if ((n as El).type === 'button') all.push(n as El)
    walk((n as El).props.children)
  }
  walk(out)
  return all
}

describe('MAIN by touch alone (review of #1084): every mode in the list from TERRAIN, and back to TERRAIN', () => {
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
    const roles = modeRoles()
    // HOP is VIEW's button now, not a mode to go to (owner, 2026-12-03): every other mode in the list.
    const wanted = [...roles.ring, ...(roles.second ? [roles.second] : [])].filter((m) => m !== 'hop').sort()
    const reached = await explore(order, off, [], 6)
    // Every mode the list has on, from MAIN, by touch.
    for (const m of wanted) expect(reached.has(m as string), `${m} from TERRAIN`).toBe(true)
    // And from each, back to TERRAIN by touch.
    for (const [mode, path] of reached) {
      if (mode === 'terrain') continue
      const back = await explore(order, off, path, 6)
      expect(back.has('terrain'), `${mode} back to TERRAIN after ${path.join(' > ')}`).toBe(true)
    }
  })

  it('TERRAIN switched off and opened by name: no way back on the row (owner: "The view button is all we need"); VIEW, then BUILD in the view menu', () => {
    setList(['walk', 'view', 'terrain', 'hop', 'build', 'scan'], ['terrain'])
    switchMode('build')
    switchMode('terrain')
    expect(currentPadMode()).toBe('terrain')
    expect(dock().some((x) => x.type === 'button' && has(x, 'terraindock__btn--back'))).toBe(false)
    expect(dock().some((x) => has(x, 'terraindock__cell--back'))).toBe(true)
    press(dock().find((x) => x.type === 'button' && has(x, 'terraindock__btn--view'))!)
    expect(currentPadMode()).toBe('view')
    press(viewMenu().find((x) => has(x, 'hyper__btn--build'))!)
    expect(currentPadMode()).toBe('build')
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

describe('the tour\'s build step from TERRAIN (review of #1084: "Tap the mode button until it says BUILD")', () => {
  const facts: BuildFacts = { menuOpen: false, itemsOpen: null, shardActionsOpen: false, inWorkshop: true, building: false, armed: false, picking: false, lined: false }
  /** The control a stage glows, among what is drawn: in MAIN the row, elsewhere the pad. */
  const glowed = (glow: string): El | undefined => {
    const els = currentPadMode() === 'terrain' ? dock() : currentPadMode() === 'view' ? viewMenu() : pad()
    return els.find((x) => x.type === 'button' && glow.split(',').some((g) => {
      const [pos, ...nots] = g.trim().split(':not(')
      return pos.split('.').filter(Boolean).every((c) => has(x, c)) && nots.every((n) => !has(x, n.replace(/[.)]/g, '')))
    }))
  }

  it.each([['the teaching list', ['walk', 'hop', 'terrain', 'view', 'build', 'scan'] as ModeId[], ['terrain'] as ModeId[]], ['the default list', null, [] as ModeId[]]])('%s: VIEW on the row, then BUILD in the view menu, reaches BUILD', (_name, order, off) => {
    if (order) setList(order, off)
    switchMode('terrain')
    expect(currentPadMode()).toBe('terrain')
    for (let k = 0; k < 4 && currentPadMode() !== 'build'; k++) {
      const stage = buildStage({ ...facts, terrain: currentPadMode() === 'terrain', viewing: currentPadMode() === 'view', building: useBuilder.getState().active })
      const b = glowed(BUILD_STAGES[stage].glow)
      expect(b, `${stage}: ${BUILD_STAGES[stage].glow} is drawn`).toBeDefined()
      press(b!)
    }
    expect(currentPadMode()).toBe('build')
    expect(buildStage({ ...facts, building: true })).toBe('object')
  })
})
