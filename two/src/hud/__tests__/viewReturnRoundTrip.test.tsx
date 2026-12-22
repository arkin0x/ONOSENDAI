/**
 * viewReturnRoundTrip.test.tsx - RETURN TO AVATAR from any view gives the whole interface back, in the mode you were
 * in (owner, 2026-12-14: after looking at a prior event in his chain, RETURN TO AVATAR left no mode bar and no VIEW
 * controls, GO could not be reached, and only a reload got out).
 *
 * The cause: the CHAIN chip's step under a standing view (explore) puts the scene in history with the view's focus
 * kept. RETURN ended the focus (clearFocus) and put the anchor home, but the history index stayed, so the pad stayed
 * the old HOP's and viewOrMain would not open MAIN or VIEW in history. clearFocus now ends the history with the look.
 *
 * For each way into a view, from MAIN walking at your head: the chain scrub (a prior event, VIEW HERE, a step in it),
 * the hyperjump look (the ride's look, THE RIDE), a block view (VIEWING BLOCK 101 · PORT) and the cursor VIEW (VIEW
 * from MAIN's row, the cursor off you), each with and without a chain step under it, the bar's RETURN brings MAIN
 * back: walking at your head, out of history, no focus, no hyperspace view, MAIN's pad with none of the old one, MAIN's
 * bottom row as it was, and no VIEWING bar left. (Escape on the bars runs the same clearFocus and viewOrMain.)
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
  const g = globalThis as { addEventListener?: unknown; removeEventListener?: unknown }
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
const published = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  publish: vi.fn(async () => { published.n++; return { ok: true } }),
  publishMany: vi.fn(async () => { published.n++; return { ok: true } }),
  publishOnceTo: vi.fn(async () => { published.n++; return { ok: true } }),
  publishLight: vi.fn(async () => { published.n++; return true }),
  publishFirst: vi.fn(async () => { published.n++; return { ok: true } }),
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
import { TerrainDock } from '../../terrain/TerrainDock'
import { FocusBar } from '../FocusBar'
import { HyperspaceViewBar } from '../HyperspaceBar'
import { useCyberspace } from '../../store/useCyberspace'
import { useWalk } from '../../store/useWalk'
import { useTerrain } from '../../store/useTerrain'
import { useChainUi } from '../../store/useChainUi'
import { useHyperspace, ownHyperspaceView, viewHyperspace, exitHyperspaceView } from '../../store/useHyperspace'
import { stepChain } from '../../store/useBuilder'
import { currentPadMode, hotkeyMode, switchMode } from '../../store/padMode'
import { resetModes } from '../../store/modeOrder'
import { openFreeView, pressView, returnToAvatar, useViewToggle, viewKey } from '../../store/viewToggle'
import { strandedInHop, watchMainOrView } from '../../store/mainOrView'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { provedHop } from '../../store/fixtures/provedHop'

const S = () => useCyberspace.getState()

type El = ReactElement<Record<string, unknown> & { className?: string; children?: ReactNode; onClick?: () => void }>

/** Every element `draw` returns (its own, not its children components'), its hooks run inside a render. */
function tree(draw: () => ReactNode): El[] {
  let out: ReactNode = null
  renderToString(createElement(() => { out = draw(); return null }))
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
const classes = (els: El[]): string[] => els.map((x) => String(x.props.className ?? '')).filter(Boolean)
/** The pad's layout: each element's own classes, in order (the state words like is-on aside). */
const layout = (): string[] => classes(tree(() => TouchControls())).map((c) => c.split(' ').filter((w) => !/^is-|^nc-/.test(w)).join(' '))
/** The old pad's parts: the zoom keys, the globe and cube, the 2^n hub. */
const oldPadParts = (): string[] => classes(tree(() => TouchControls())).filter((c) => /touchpad__hub|touchpad__key--(earth|cube|zoomout|zoomin|region)\b/.test(c))
const focusBar = (): string => renderToString(createElement(FocusBar))
const rideBar = (): string => renderToString(createElement(HyperspaceViewBar))

/** The RETURN on whichever VIEWING bar stands, and its words. */
function returnButton(): { words: string; press: () => void } {
  for (const bar of [() => FocusBar(), () => HyperspaceViewBar()]) {
    const b = tree(bar).find((x) => x.type === 'button' && String(x.props.className ?? '').includes('hyperbar__end'))
    if (b) return { words: renderToString(b as ReactElement), press: () => b.props.onClick!() }
  }
  throw new Error(`no RETURN on screen (mode ${currentPadMode()}, focus ${S().focus?.label ?? null}, history ${S().exploreIndex})`)
}

/** Land one hop of `dx` gibsons along x, as a proof landing does. */
async function land(dx: bigint): Promise<void> {
  const s = S()
  useCyberspace.setState({ pendingTarget: { ...s.position, x: s.position.x + dx } })
  await s.applyProofMessage({
    type: 'done', id: 0, mode: 'hop', elapsedMs: 1, ...provedHop(S()),
    terrainK: 8, lca: { x: 1, y: 0, z: 0 }, totalOps: 1,
  })
}

let atHead: string[] = []
let row = ''

beforeEach(async () => {
  if (useTerrain.getState().active) await useTerrain.getState().exit()
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  if (S().spectate) S().endSpectate()
  exitHyperspaceView()
  S().clearFocus()
  S().explore(null)
  await placeSpawn()
  if (S().actions().length < 3) { await land(1n); await land(1n) }
  S().cancel()
  resetModes()
  useViewToggle.setState({ fromMain: false, terrainFrom: null })
  useChainUi.setState({ explorerOpen: false })
  switchMode('terrain')
  expect(currentPadMode()).toBe('terrain')
  expect(S().walking).toBe(true)
  atHead = layout()
  row = renderToString(createElement(TerrainDock))
  published.n = 0
})

/** The whole interface back, in MAIN at your head. */
function mainRestored(): void {
  expect(currentPadMode()).toBe('terrain')
  expect(useTerrain.getState().active).toBe(true)
  expect(S().walking).toBe(true)
  expect(S().exploreIndex).toBeNull()
  expect(S().focus).toBeNull()
  expect(S().atHead()).toBe(true)
  expect(useHyperspace.getState().viewOwned).toBe(false)
  expect(oldPadParts()).toEqual([])
  expect(layout()).toEqual(atHead)
  expect(renderToString(createElement(TerrainDock))).toBe(row)
  expect(focusBar()).toBe('')
  expect(rideBar()).toBe('')
  expect(published.n).toBe(0)
}

/** Each way into a view from MAIN, as the player gets there. */
const ENTRIES: Array<[string, () => void]> = [
  // A prior event in your chain: the CHAIN chip's back one, then VIEW HERE at it.
  ['chain scrub (a prior event, VIEW HERE)', () => {
    useChainUi.setState({ explorerOpen: true })
    stepChain(-1)
    expect(S().exploreIndex).toBe(1)
    S().viewHere()
    expect(currentPadMode()).toBe('view')
  }],
  // The ride's look at the whole cube (HyperspacePanel startRide): a plain look hyperspace owns.
  ['hyperjump look (THE RIDE)', () => {
    ownHyperspaceView()
    S().focusOn({ x: 1n << 84n, y: 1n << 84n, z: 1n << 84n }, S().plane, 'THE RIDE', 81)
    expect(useHyperspace.getState().viewOwned).toBe(true)
  }],
  // A hyperspace block from the HYPERSPACE chip or panel: VIEWING BLOCK 101 · PORT.
  ['block view (BLOCK 101 · PORT)', () => {
    viewHyperspace({ ...S().position, x: S().position.x + (1n << 40n) }, S().plane, 'BLOCK 101 · PORT', 34, 101)
    expect(S().focus?.view).toBe(true)
    expect(useHyperspace.getState().viewedStop).toBe(101)
  }],
  // VIEW from MAIN's row, the cursor driven off you.
  ['cursor VIEW', () => {
    expect(openFreeView()).toBe('view')
    S().moveCursor({ axis: 'x', dir: 1 })
    expect(S().cursor).not.toEqual(S().position)
  }],
]

describe('RETURN TO AVATAR from a view restores the interface and the mode (owner, 2026-12-14)', () => {
  it.each(ENTRIES)('%s, then a step back along the chain under it: RETURN brings MAIN back', (_name, enter) => {
    enter()
    // The CHAIN chip's back one under the view: the scene goes into history with the look still standing.
    useChainUi.setState({ explorerOpen: true })
    stepChain(-1)
    expect(S().exploreIndex).not.toBeNull()
    expect(S().focus).not.toBeNull()
    const ret = returnButton()
    expect(ret.words).toMatch(/RETURN/)
    ret.press()
    mainRestored()
  })

  it.each(ENTRIES.filter(([name]) => name.startsWith('hyperjump')))('%s straight back: RETURN brings MAIN back', (_name, enter) => {
    enter()
    returnButton().press()
    mainRestored()
  })

  it.each(ENTRIES.filter(([name]) => !name.startsWith('hyperjump')))('%s straight back: VIEW again (no RETURN bar in VIEW) brings MAIN back', (_name, enter) => {
    enter()
    expect(focusBar()).toBe('')
    expect(pressView()).toBe('terrain')
    // VIEW's slot recalls first when the cursor is off you (owner, 2026-12-07): either way MAIN is back at your head.
    if (currentPadMode() !== 'terrain') pressView()
    mainRestored()
  })
})

/** Let the MAIN-or-VIEW watcher look (it checks on a microtask, after the change that set it off). */
async function watcherLooks(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

/**
 * Every way out of a look with the CHAIN chip stepped back under it, on the current v2 (owner, 2026-12-17 re-check of
 * the 2026-12-14 report). The bar's RETURN and its Escape, the ride's look's RETURN, and V all go through one path
 * (viewToggle returnToAvatar). And your own history left standing with MAIN shut and no look over it (Cyberspace TV
 * started while MAIN looked back put it back that way) was the owner's screen exactly: the CHAIN chip, the crew, the fold
 * arrow, CHAT and CONTROLS, no mode bar, and the old HOP pad under CONTROLS. The watcher brings that back to the latest
 * and MAIN now (mainOrView hopInProgress, viewToggle viewOrMain).
 */
/** ENTRIES, and a plain look: a shard's place (GO TO IT, a card's location), the scene on it with no cursor. */
const LOOKS: Array<[string, () => void]> = [...ENTRIES, ['plain look (a shard\'s place)', () => {
  S().focusItem({ ...S().position, x: S().position.x + 5n }, S().plane, 'A SHARD', 4)
  expect(S().focus?.drive).toBeFalsy()
}]]

describe('every way out of a view over your history restores MAIN (owner, 2026-12-14, re-checked 2026-12-17)', () => {
  it.each(LOOKS)('%s, then a step back under it: V brings MAIN back (it did nothing)', (_name, enter) => {
    enter()
    useChainUi.setState({ explorerOpen: true })
    stepChain(-1)
    expect(S().exploreIndex).not.toBeNull()
    // The old HOP's pad, no mode bar: what V used to leave as it was.
    expect(currentPadMode()).toBe('hop')
    viewKey(hotkeyMode)
    mainRestored()
  })

  it.each(LOOKS)('%s, then a step back under it: RETURN TO AVATAR (the one path) brings MAIN back', (_name, enter) => {
    enter()
    useChainUi.setState({ explorerOpen: true })
    stepChain(-1)
    expect(returnToAvatar()).toBe('terrain')
    mainRestored()
  })

  it('MAIN looking back, then MAIN shut under it (as Cyberspace TV starting there does): the watcher opens MAIN at the latest', async () => {
    const stop = watchMainOrView(async () => {})
    try {
      await watcherLooks()
      // MAIN's own history: the CHAIN chip's back one, MAIN standing (store/mainHistory.ts).
      useChainUi.setState({ explorerOpen: true })
      stepChain(-1)
      expect(S().exploreIndex).toBe(1)
      expect(currentPadMode()).toBe('terrain')
      // TV's start ends MAIN quietly (store/useTv.ts leaveMain) and its stop puts the history back with no look.
      // (Shut at once, as its first line does: the watcher looks after this turn.)
      void useTerrain.getState().exit()
      expect(useTerrain.getState().active).toBe(false)
      expect(S().exploreIndex).toBe(1)
      expect(S().focus).toBeNull()
      // The owner's screen: the old HOP with history under it, which the watcher used to leave alone.
      expect(strandedInHop()).toBe(true)
      await watcherLooks()
      mainRestored()
    } finally { stop() }
  })

  it('a look ended over your history any way at all (focus gone, history kept): the watcher opens MAIN at the latest', async () => {
    const stop = watchMainOrView(async () => {})
    try {
      await watcherLooks()
      expect(openFreeView()).toBe('view')
      useChainUi.setState({ explorerOpen: true })
      stepChain(-1)
      // A look's end that forgets the history under it, as RETURN did before #1280.
      useCyberspace.setState({ focus: null })
      await watcherLooks()
      mainRestored()
    } finally { stop() }
  })
})
