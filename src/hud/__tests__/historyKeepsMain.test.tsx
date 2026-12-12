/**
 * historyKeepsMain.test.tsx - MAIN keeps its layout while you step back through your chain (owner, 2026-12-05: "Look
 * how the layout completely changes when I go back on the back arrow of my chain panel to see my history. Everything
 * should stay the same as it was in the first picture where I'm not running back my chain").
 *
 * - In MAIN, one step back (the CHAIN chip's back one): MAIN stays open, the walk stops (nothing queued, nothing in
 *   flight), and the pad is MAIN's (the stick's place, JUMP and DOWN, VIEW) with none of the old pad (the zoom keys,
 *   the globe and cube, the 2^n hub); MAIN's tools, hotbar and bottom row are drawn; the folded chat stays CHAT.
 * - RETURN TO LATEST, the go-to-head step and closing the chip each bring MAIN back walking at your head.
 * - A press of a MAIN control in history comes back to the latest and does nothing else, nothing queued, mined or
 *   published: JUMP, DOWN, the stick's tap, W, Space, Z, GRAVITY, F, G, Q, E and the PLACE, SMASH and SURVEY buttons.
 *   A tap on the scene mines nothing, and the mouse is left free.
 * - A placement asked for from anywhere while MAIN looks back (the BAG's PLACE, ITEMS', BLUEPRINTS', the workshop's)
 *   lines nothing up and comes back; cards already up stand down, and a slot change under them lines nothing up.
 * - MAKE's tiles and composers (MESSAGE's PLACE, CHEST) refuse the same way: back to the latest, nothing opened or
 *   lined up, what was typed kept.
 * - A send under way when MAIN looks back is left to finish; when it ends (failed, or done with AGAIN lining the
 *   same thing up) with MAIN still looking back, the cards stand down. deploy() in MAIN's history comes back to the
 *   latest and sends nothing.
 * - A SMASH hold, its confirm, a SURVEY hold and a CARD press begun at the head let go when MAIN looks back.
 * - The plane stays a letter on the compass, LOOK stays, and the CHAIN chip is open whenever MAIN looks back.
 * - VIEW HERE still opens VIEW at the action in history; a spectation from history closes MAIN, as before.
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
// A finger on the screen or not (the stick's place is drawn for a finger): off unless a test turns it on.
const finger = vi.hoisted(() => ({ on: false }))
vi.mock('../../hooks/useFingerInput', async (orig) => ({
  ...(await orig() as object),
  useFingerInput: () => finger.on,
}))
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
const published = vi.hoisted(() => ({ n: 0 }))
// Every way the app sends an event, counted: none may run while MAIN looks back.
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
vi.mock('../../lib/inbox', async (orig) => ({
  ...(await orig() as object),
  publishTo: vi.fn(async () => { published.n++; return { ok: true } }),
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
import { useCyberspace } from '../../store/useCyberspace'
import { useWalk } from '../../store/useWalk'
import { useTerrain } from '../../store/useTerrain'
import { useChainUi } from '../../store/useChainUi'
import { stepChain, walkChain } from '../../store/useBuilder'
import { currentPadMode, switchMode } from '../../store/padMode'
import { inMainHistory } from '../../store/mainHistory'
import { walkKeyDown } from '../../hooks/useKeyboard'
import { GravityChip, TerrainScreen, terrainKeys, terrainMouseBusy, terrainPointer, pressCard, releaseCard } from '../../terrain/TerrainView'
import { terrainInput } from '../../terrain/terrainInput'
import { PlaneChip } from '../PlaneChip'
import { WalkLookSphere } from '../WalkLookSphere'
import { WalkStickZone } from '../WalkStick'
import { placeFromBag } from '../../terrain/bagPlace'
import { BACK_AT_LATEST, beginMainPlacing, mainRefusal } from '../../store/mainPlace'
import { makeTile } from '../BagMake'
import { useStash } from '../stash'
import '../../store/placeSession'
import { useShards } from '../../store/useShards'
import { DeployBar } from '../DeployBar'
import { startSmashHold, useSmashHold } from '../../terrain/smashHold'
import { startSurveyHold, useSurveyHold } from '../../terrain/surveyHold'
import { askBeforeSmash, useSmashConfirm } from '../../lib/blueprint/smashConfirm'
import { useSurveyCard } from '../../terrain/surveyCard'
import { terrainCursor } from '../../lib/terrain/terrainCursor'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { provedHop } from '../../store/fixtures/provedHop'

const S = () => useCyberspace.getState()

type El = ReactElement<Record<string, unknown> & { className?: string; children?: ReactNode }>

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
/** Every element the pad draws. */
const pad = (): El[] => tree(() => TouchControls())
const classes = (els: El[]): string[] => els.map((x) => String(x.props.className ?? '')).filter(Boolean)
const has = (el: El, cls: string): boolean => String(el.props.className ?? '').split(' ').includes(cls)
const press = (b: El): void => { (b.props.onPointerDown as (e: unknown) => void)({ preventDefault: () => {}, stopPropagation: () => {}, pointerId: 1, pointerType: 'touch' }) }

/** What the pad's layout is made of: each element's own classes, in order (the state words like is-on aside). */
function layout(): string[] {
  return classes(pad()).map((c) => c.split(' ').filter((w) => !/^is-|^nc-/.test(w)).join(' '))
}

/** The old pad's parts: the zoom keys, the globe and cube, the 2^n hub. */
function oldPadParts(): string[] {
  return classes(pad()).filter((c) => /touchpad__hub|touchpad__key--(earth|cube|zoomout|zoomin|region)\b/.test(c))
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

/** Nothing of the walk queued or under way. */
function walkIdle(): boolean {
  const w = useWalk.getState()
  return w.queue.length === 0 && w.open === null && w.running === null && w.behind === 0
}

beforeEach(async () => {
  if (useTerrain.getState().active) await useTerrain.getState().exit()
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  if (S().spectate) S().endSpectate()
  S().clearFocus()
  S().explore(null)
  await placeSpawn()
  if (S().actions().length < 3) { await land(1n); await land(1n) }
  S().cancel()
  useCyberspace.setState({ placeAim: null })
  useShards.setState({ deployStatus: 'idle', deployError: null })
  if (useShards.getState().pending) useShards.getState().cancelDeploy()
  useSurveyCard.setState({ open: null })
  useChainUi.setState({ explorerOpen: false })
  switchMode('terrain')
  expect(currentPadMode()).toBe('terrain')
  expect(S().walking).toBe(true)
  published.n = 0
})

describe('MAIN in history (owner, 2026-12-05)', () => {
  it('one step back keeps MAIN open with its layout; the walk stops; the old pad never shows', () => {
    const atHead = layout()
    // MAIN's pad at the head: the stick's place, JUMP and DOWN, the VIEW button.
    expect(atHead.some((c) => c.includes('walkstick-slot'))).toBe(true)
    expect(atHead.some((c) => c.includes('touchpad__key--jump'))).toBe(true)
    expect(oldPadParts()).toEqual([])
    const row = renderToString(createElement(TerrainDock))

    useChainUi.setState({ explorerOpen: true })
    stepChain(-1)
    expect(S().exploreIndex).toBe(1)
    expect(useTerrain.getState().active).toBe(true)
    expect(currentPadMode()).toBe('terrain')
    expect(S().walking).toBe(false)
    expect(walkIdle()).toBe(true)
    expect(inMainHistory()).toBe(true)
    // The same pad, element for element; none of the old one.
    expect(layout()).toEqual(atHead)
    expect(oldPadParts()).toEqual([])
    // MAIN's bottom row as it was.
    expect(renderToString(createElement(TerrainDock))).toBe(row)
    // Further back, the same.
    stepChain(-1)
    expect(S().exploreIndex).toBe(0)
    expect(layout()).toEqual(atHead)
  })

  it.each([
    ['RETURN TO LATEST', () => walkChain(null)],
    ['the go-to-head step', () => stepChain(50)],
    ['closing the CHAIN chip', () => useChainUi.getState().setExplorerOpen(false)],
  ])('%s brings MAIN back walking at your head, nothing published', (_name, leave) => {
    const atHead = layout()
    useChainUi.setState({ explorerOpen: true })
    stepChain(-1)
    expect(inMainHistory()).toBe(true)
    leave()
    expect(S().exploreIndex).toBeNull()
    expect(useTerrain.getState().active).toBe(true)
    expect(S().walking).toBe(true)
    expect(S().atHead()).toBe(true)
    expect(walkIdle()).toBe(true)
    expect(layout()).toEqual(atHead)
    expect(published.n).toBe(0)
  })

  it('a press of a MAIN control in history comes back to the latest and does nothing else', () => {
    const jumpAt = (): El => { const b = pad().find((x) => x.type === 'button' && has(x, 'touchpad__key--jump')); if (!b) throw new Error('no JUMP'); return b }
    const events = S().events.length
    // JUMP on the pad.
    stepChain(-1)
    press(jumpAt())
    expect(S().exploreIndex).toBeNull()
    expect(S().walking).toBe(true)
    expect(walkIdle()).toBe(true)
    // W on the keyboard.
    stepChain(-1)
    expect(walkKeyDown({ code: 'KeyW', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })).toBe(true)
    expect(S().exploreIndex).toBeNull()
    expect(S().walking).toBe(true)
    expect(walkIdle()).toBe(true)
    // Its letters' repeats while held add nothing more, and keys that are not WALK's go on as ever.
    stepChain(-1)
    expect(walkKeyDown({ code: 'KeyP', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })).toBe(false)
    expect(S().exploreIndex).toBe(1)
    walkChain(null)
    expect(S().events.length).toBe(events)
    expect(published.n).toBe(0)
  })

  it('VIEW HERE from history opens VIEW at that action; MAIN closes as before', () => {
    stepChain(-1)
    const there = { ...S().anchor }
    S().viewHere()
    expect(currentPadMode()).toBe('view')
    expect(useTerrain.getState().active).toBe(false)
    expect(S().focus?.position).toEqual(there)
    expect(oldPadParts()).not.toContain('touchpad__hub')
  })

  it('a spectation begun from history closes MAIN, as one begun at the head does', () => {
    stepChain(-1)
    S().beginSpectate('ab'.repeat(32))
    expect(useTerrain.getState().active).toBe(false)
    expect(inMainHistory()).toBe(false)
    S().endSpectate()
  })

  /** Back at the latest, walking, nothing queued, mined or published. */
  const cameBack = (): void => {
    expect(S().exploreIndex).toBeNull()
    expect(S().walking).toBe(true)
    expect(useTerrain.getState().active).toBe(true)
    expect(walkIdle()).toBe(true)
    expect(terrainInput.action).toBeNull()
    expect(useSmashHold.getState().since).toBeNull()
    expect(useSurveyHold.getState().since).toBeNull()
    expect(published.n).toBe(0)
  }
  const keys = (code: string) => ({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, repeat: false })
  /** A key as WALK's handler reads it. */
  const key = (code: string) => ({ ...keys(code), preventDefault: () => {} })
  /** A key as the window hears it, in capture (TERRAIN's keys). */
  const keyEvent = (type: string, code: string): Event => Object.assign(new Event(type, { cancelable: true }), keys(code))

  it('every MAIN press in history comes back to the latest and does only that', () => {
    terrainInput.action = null
    const events = S().events.length
    const btn = (els: El[], cls: string): El => { const b = els.find((x) => x.type === 'button' && has(x, cls)); if (!b) throw new Error(`no ${cls}`); return b }
    // The pad: JUMP, DOWN, and a tap on the stick's place.
    for (const cls of ['touchpad__key--jump', 'touchpad__key--down']) {
      stepChain(-1)
      press(btn(pad(), cls))
      cameBack()
    }
    finger.on = true
    try {
      stepChain(-1)
      const stick = pad().find((x) => x.type === WalkStickZone)
      expect(stick).toBeDefined()
      expect((stick!.props.onLand as () => boolean)()).toBe(true)
      cameBack()
    } finally { finger.on = false }
    // WALK's keys: W, Space, Z, and F (down). R is SMASH and C the CHAT past the tour (owner, 2026-12-12), TERRAIN's below.
    for (const code of ['KeyW', 'Space', 'KeyZ', 'KeyF']) {
      stepChain(-1)
      expect(walkKeyDown(key(code))).toBe(true)
      cameBack()
    }
    expect(useWalk.getState().gravity).toBe(false)
    // GRAVITY.
    stepChain(-1)
    ;(btn(tree(() => GravityChip()), 'terrain-gravity').props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } })
    expect(useWalk.getState().gravity).toBe(false)
    cameBack()
    // TERRAIN's keys: R (SMASH since 2026-12-12), G, Q, E (heard on the window in capture). F is WALK's down (owner, 2026-12-11).
    const win = new EventTarget()
    const stop = terrainKeys(win)
    try {
      for (const code of ['KeyR', 'KeyG', 'KeyQ', 'KeyE']) {
        stepChain(-1)
        const e = keyEvent('keydown', code)
        win.dispatchEvent(e)
        expect(e.defaultPrevented).toBe(true)
        cameBack()
        win.dispatchEvent(keyEvent('keyup', code))
      }
    } finally { stop() }
    // The PLACE, SMASH and SURVEY buttons (SURVEY shown by a hold's state, as while one is offered).
    for (const cls of ['terrain-act--place', 'terrain-act--smash', 'terrain-act--survey']) {
      stepChain(-1)
      const survey = cls === 'terrain-act--survey'
      // SURVEY's button is drawn while a chunk is open to survey, or a hold's state says one is under way.
      if (survey) useSurveyHold.setState({ since: 1, offer: false })
      const b = btn(tree(() => TerrainScreen({ covered: false })), cls)
      if (survey) useSurveyHold.setState({ since: null })
      ;(b.props.onPointerDown as (e: unknown) => void)({ preventDefault: () => {}, stopPropagation: () => {}, pointerId: 1, currentTarget: { releasePointerCapture: () => {} } })
      cameBack()
    }
    // A key that acts on nothing in the world (P, the plane) goes on as ever.
    stepChain(-1)
    expect(walkKeyDown(key('KeyP'))).toBe(false)
    expect(S().exploreIndex).toBe(1)
    walkChain(null)
    expect(S().events.length).toBe(events)
    expect(published.n).toBe(0)
  })

  it('a tap on the scene in history mines nothing, stays in history, and the mouse is left free', () => {
    class FakeCanvas extends EventTarget {
      tagName = 'CANVAS'
      dataset = { scene: 'main' }
      closest(): null { return null }
      getBoundingClientRect() { return { left: 0, top: 0, width: 400, height: 800 } }
    }
    const canvas = new FakeCanvas()
    const at = (type: string): void => { canvas.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { pointerId: 1, pointerType: 'touch', button: 0, clientX: 200, clientY: 400, movementX: 0, movementY: 0 })) }
    const stop = terrainPointer(canvas)
    try {
      expect(terrainMouseBusy()).toBe(false)
      stepChain(-1)
      terrainInput.action = null
      at('pointerdown'); at('pointerup')
      expect(terrainInput.action).toBeNull()
      expect(inMainHistory()).toBe(true)
      expect(terrainMouseBusy()).toBe(true)
      walkChain(null)
      expect(terrainMouseBusy()).toBe(false)
      // At the head the same tap mines, as ever.
      at('pointerdown'); at('pointerup')
      expect((terrainInput.action as { kind: string } | null)?.kind).toBe('mine')
    } finally {
      stop()
      terrainInput.action = null
    }
  })

  it('a placement asked for in history (BAG, ITEMS, BLUEPRINTS, the workshop) lines nothing up and comes back', () => {
    for (const tab of ['shards', 'items', 'blueprints'] as const) {
      stepChain(-1)
      const start = vi.fn(() => null)
      expect(placeFromBag(tab as never, start)).toBe(BACK_AT_LATEST)
      expect(start).not.toHaveBeenCalled()
      expect(S().placeAim).toBeNull()
      expect(useShards.getState().pending).toBeNull()
      cameBack()
    }
    // Lined up from elsewhere (the workshop's PLACE IT): refused over MAIN's history, and back at the latest.
    stepChain(-1)
    useShards.setState({ pending: { type: 'shard', shardId: 'a'.repeat(64), from: 'workshop' } as never })
    expect(useShards.getState().pending).toBeNull()
    expect(S().placeAim).toBeNull()
    cameBack()
    // The choke point itself, with a look-ahead cell left from before the step back: nothing aimed by it.
    stepChain(-1)
    terrainCursor.ahead = [1, 1, 1] as never
    expect(beginMainPlacing()).toBe(BACK_AT_LATEST)
    expect(S().placeAim).toBeNull()
    terrainCursor.ahead = null
    cameBack()
  })

  it('cards up over MAIN stand down when it looks back; a slot change under them lines nothing up', () => {
    useShards.setState({ pending: { type: 'shard', shardId: 'b'.repeat(64) } as never })
    useCyberspace.setState({ placeAim: { ...S().position } })
    stepChain(-1)
    expect(inMainHistory()).toBe(true)
    expect(S().placeAim).toBeNull()
    expect(useShards.getState().pending).toBeNull()
    const inv = useTerrain.getState().inventory
    useTerrain.getState().selectSlot((inv.slot + 1) % inv.hotbar.length)
    expect(S().placeAim).toBeNull()
    expect(useShards.getState().pending).toBeNull()
    expect(inMainHistory()).toBe(true)
    expect(published.n).toBe(0)
    walkChain(null)
  })

  it('a SMASH hold, its confirm, a SURVEY hold and a CARD press begun at the head let go when MAIN looks back', async () => {
    const smashed = vi.fn()
    const surveyed = vi.fn()
    const go = vi.fn()
    startSmashHold([0, 0, 0], 40, true, smashed)
    startSurveyHold(surveyed)
    askBeforeSmash({ words: 'x', count: 1, rare: [], miss: null } as never, go)
    pressCard()
    expect(useSmashHold.getState().since).not.toBeNull()
    expect(useSurveyHold.getState().since).not.toBeNull()
    expect(useSmashConfirm.getState().ask).not.toBeNull()
    stepChain(-1)
    expect(useSmashHold.getState().since).toBeNull()
    expect(useSurveyHold.getState().since).toBeNull()
    expect(useSmashConfirm.getState().ask).toBeNull()
    expect(releaseCard()).toBe(false)
    await new Promise((r) => setTimeout(r, 2500))
    expect(smashed).not.toHaveBeenCalled()
    expect(surveyed).not.toHaveBeenCalled()
    expect(go).not.toHaveBeenCalled()
    expect(published.n).toBe(0)
    walkChain(null)
  }, 10_000)

  it('the plane stays a letter on the compass and LOOK stays where it was', () => {
    const plane = renderToString(createElement(PlaneChip))
    const look = renderToString(createElement(WalkLookSphere))
    expect(plane).toContain('planeletter')
    stepChain(-1)
    expect(renderToString(createElement(PlaneChip))).toBe(plane)
    expect(renderToString(createElement(PlaneChip))).not.toContain('planechip')
    expect(renderToString(createElement(WalkLookSphere))).toBe(look)
    walkChain(null)
  })

  it('the CHAIN chip opens when MAIN looks back with it shut, and shuts again back at the latest', () => {
    expect(useChainUi.getState().explorerOpen).toBe(false)
    stepChain(-1)
    expect(useChainUi.getState().explorerOpen).toBe(true)
    walkChain(null)
    expect(useChainUi.getState().explorerOpen).toBe(false)
    // Opened by hand first, it stays open after.
    useChainUi.getState().setExplorerOpen(true)
    stepChain(-1)
    walkChain(null)
    expect(useChainUi.getState().explorerOpen).toBe(true)
  })

  it('G with the survey card open closes the card, not the history', () => {
    stepChain(-1)
    useSurveyCard.setState({ open: 'k' })
    const win = new EventTarget()
    const stop = terrainKeys(win)
    try {
      win.dispatchEvent(keyEvent('keydown', 'KeyG'))
      win.dispatchEvent(keyEvent('keyup', 'KeyG'))
    } finally { stop() }
    expect(useSurveyCard.getState().open).toBeNull()
    expect(inMainHistory()).toBe(true)
    walkChain(null)
  })

  it.each([
    ['fails', () => useShards.setState({ deployStatus: 'error', deployError: 'refused' })],
    // (Done, store/useBuilder.ts also stands a copy down where no BUILD session runs; mainPlace stands it down first.)
    ['is done and AGAIN lines the same up', () => useShards.setState({ deployStatus: 'done', pending: { type: 'shard', shardId: 'd'.repeat(64) } as never })],
  ])('a send under way at the step back that then %s: the cards stand down, no DEPLOY, nothing sent from history', (_name, end) => {
    const deployBar = (): string => renderToString(createElement(DeployBar, { pad: true }))
    useShards.setState({ pending: { type: 'shard', shardId: 'c'.repeat(64) } as never })
    useCyberspace.setState({ placeAim: { ...S().position } })
    useShards.setState({ deployStatus: 'working' })
    stepChain(-1)
    // Under way, it is left to finish: it was aimed at your head before you looked back.
    expect(inMainHistory()).toBe(true)
    expect(S().placeAim).not.toBeNull()
    end()
    expect(inMainHistory()).toBe(true)
    expect(S().placeAim).toBeNull()
    expect(useShards.getState().pending).toBeNull()
    expect(deployBar()).not.toContain('deploybar__deploy')
    expect(published.n).toBe(0)
    walkChain(null)
  })

  it('deploy() in MAIN\'s history comes back to the latest and sends nothing', async () => {
    stepChain(-1)
    await useShards.getState().deploy()
    expect(S().exploreIndex).toBeNull()
    expect(S().walking).toBe(true)
    expect(published.n).toBe(0)
  })

  it('MAKE refuses in history the same way: back to the latest, no composer, nothing lined up', () => {
    // A composer's PLACE (MESSAGE asks mainRefusal before it lines anything up): the word, and back.
    stepChain(-1)
    expect(mainRefusal()).toBe(BACK_AT_LATEST)
    cameBack()
    // A composer's tile: it does not open.
    useStash.setState({ message: false })
    stepChain(-1)
    makeTile('message')
    expect(useStash.getState().message).toBe(false)
    cameBack()
    // A tile that lines up at once (CHEST), through the bag's PLACE.
    stepChain(-1)
    makeTile('chest')
    expect(useShards.getState().pending).toBeNull()
    expect(S().placeAim).toBeNull()
    cameBack()
  })
})
