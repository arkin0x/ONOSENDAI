/**
 * viewTouch.test.tsx - VIEW on a touch screen (owner, 2026-12-03, the touch
 * cursor in VIEW): the 3 by 3 pad stands behind NUDGE (a mouse too) and the
 * CAMERA spheres go with a finger (a mouse keeps them); NUDGE opens the pad's arrows and step
 * and they move the cursor; the bottom row takes MAIN's slots (the lit VIEW in
 * MAIN's VIEW slot); a tap on a shard puts the cursor on it first and opens it
 * once the cursor is there; a tap in empty space or on a block puts the
 * cursor on the cell the scene worked out (ViewTapLayer), and only in VIEW.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

import { nudgeOwnClick, TouchControls, ViewStar } from '../TouchControls'
import { useStarredChunks } from '../../store/starredChunks'
import { useSavedChunksUi } from '../../terrain/savedChunksUi'
import { hereOf } from '../../terrain/savedHere'
import { ViewFlyButtons } from '../ViewFlyButtons'
import { goalButtonState, StarGoalGroup } from '../GoalButton'
import { ChatDock } from '../ChatDock'
import { PlaneChip } from '../PlaneChip'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useScan } from '../../store/useScan'
import { useWalk } from '../../store/useWalk'
import { useNudge } from '../../store/nudge'
import { setFingerInput } from '../../hooks/useFingerInput'
import { placeViewCursor, shardTapMovesCursor, viewClickNow, viewDockNow, viewMouseDown, viewMouseUp, viewSceneTap, viewTouchNow } from '../../hooks/useViewTouch'
import { tapPlaced } from '../../scene/WorldShards'
import { clearShardOffer, useShardOffer } from '../shardOffer'
import { useShards, type WorldItem } from '../../store/useShards'
import { linkChatAndPad } from '../../store/usePad'
import { useChat } from '../../store/useChat'
import type { Position } from '../../lib/space'
import { TAP_SLOP_PX, takeViewTap, viewTap } from '../../lib/viewTap'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { readFileSync } from 'node:fs'

const S = () => useCyberspace.getState()
const CSS = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
/** The last rule for exactly `sel` (the one that wins), its body. */
function rule(sel: string): string {
  const at = CSS.lastIndexOf(`\n${sel} {`)
  if (at < 0) throw new Error(`no rule ${sel}`)
  return CSS.slice(at, CSS.indexOf('}', at))
}

type El = ReactElement<Record<string, unknown> & { className?: string; children?: ReactNode }>

/** Every element `C` draws, its hooks run inside a render. */
function tree(C: () => ReactNode): El[] {
  let out: ReactNode = null
  renderToString(createElement(() => { out = C(); return null }))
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
const find = (els: El[], cls: string): El | undefined => els.find((x) => has(x, cls))
const press = (b: El): void => { (b.props.onPointerDown as (e: unknown) => void)({ preventDefault: () => {}, stopPropagation: () => {} }) }

beforeEach(async () => {
  useWalk.getState().exit()
  useBuilder.getState().exit()
  useScan.getState().exit()
  S().clearFocus()
  await placeSpawn()
  S().cancel()
  useCyberspace.setState({ scaleExp: 0 })
  useNudge.setState({ open: false })
  viewTap.pending = null
})
afterEach(() => { setFingerInput(false); S().clearFocus() })
/** The cursor a few cells off your avatar in VIEW, whatever the input. */
function placeViewCursorAnyway(): void {
  useCyberspace.setState({ cursor: { ...S().cursor, x: S().cursor.x + 4n } })
}

describe('VIEW with a finger: the pad behind NUDGE, no CAMERA spheres', () => {
  it('a finger in VIEW: the pad shut behind NUDGE, the row on MAIN\'s slots, no spheres', () => {
    setFingerInput(true)
    S().viewHere()
    const els = tree(TouchControls)
    const pad = find(els, 'touchpad')!
    expect(has(pad, 'touchpad--nudge')).toBe(true)
    expect(has(pad, 'is-open')).toBe(false)
    expect(find(els, 'nudgebtn')).toBeDefined()
    expect(has(find(els, 'touchops')!, 'touchops--viewdock')).toBe(true)
    expect(find(els, 'terraindock--view')).toBeDefined()
    // The fly buttons are drawn whatever pressed last (no layout jump at a key on a phone); a touch screen never shows
    // them (a finger flies by dragging), nor a screen under 700px wide (review of #1109).
    expect(renderToString(createElement(ViewFlyButtons))).toContain('flyorbs')
    expect(CSS).toMatch(/@media \(max-width: 699px\), \(hover: none\), \(pointer: coarse\) \{\s*\.app:has\(\.terraindock--view\) \.flyorbs \{ display: none; \}/)
    // Shut means not drawn; the arrows, opened, are 44px keys over NUDGE.
    expect(rule('.app .touchpad.touchpad--nudge:not(.is-open)')).toContain('display: none;')
    expect(rule('.app .touchpad.touchpad--nudge')).toContain('grid-template-columns: repeat(3, 44px);')
    expect(rule('.nudgebtn')).toContain('height: 44px;')
  })

  it('a mouse in VIEW: the same row on MAIN\'s slots and NUDGE (owner, 2026-12-03: VIEW\'s layout is MAIN\'s); the fly buttons stay', () => {
    setFingerInput(false)
    S().viewHere()
    const els = tree(TouchControls)
    expect(has(find(els, 'touchpad')!, 'touchpad--nudge')).toBe(true)
    expect(find(els, 'nudgebtn')).toBeDefined()
    expect(has(find(els, 'touchops')!, 'touchops--viewdock')).toBe(true)
    expect(find(els, 'terraindock--view')).toBeDefined()
    // Only the tap that puts the cursor is a finger's: a mouse keeps its fly buttons.
    expect(renderToString(createElement(ViewFlyButtons))).toContain('class="flyorbs"')
  })

  it('VIEW\'s star keeps MAIN\'s rule (terrain/savedHere.ts, #1113): gold only while where you are is saved; a tap opens SAVED on its tab, as T', () => {
    S().viewHere()
    const keys = useStarredChunks.getState().keys
    try {
      useStarredChunks.setState({ keys: new Set<string>() })
      let html = renderToString(createElement(ViewStar))
      expect(html).not.toContain('is-saved')
      expect(html).toContain('fill="none"')
      useStarredChunks.setState({ keys: new Set([hereOf().chunk]) })
      html = renderToString(createElement(ViewStar))
      expect(html).toMatch(/class="viewstar[^"]*is-saved/)
      expect(html).toContain('>T</kbd>')
      useSavedChunksUi.setState({ open: false })
      let star: El | null = null
      renderToString(createElement(() => { star = ViewStar() as El; return null }))
      ;(star!.props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } })
      expect(useSavedChunksUi.getState()).toMatchObject({ open: true, tab: 'chunks' })
      ;(star!.props.onClick as (e: unknown) => void)({ currentTarget: { blur: () => {} } })
      expect(useSavedChunksUi.getState().open).toBe(false)
    } finally { useStarredChunks.setState({ keys }); useSavedChunksUi.setState({ open: false }) }
  })

  it('placing in VIEW (the quiet session: PLACE, DEPLOY, PLACE IT, MOVE, EDIT, AGAIN) keeps VIEW\'s row, a finger or a mouse; BUILD itself does not (review of #1109)', () => {
    for (const finger of [true, false]) {
      setFingerInput(finger)
      S().viewHere()
      useBuilder.setState({ active: true, quiet: true })
      let els = tree(TouchControls)
      expect(find(els, 'nudgebtn')).toBeDefined()
      expect(has(find(els, 'touchops')!, 'touchops--viewdock')).toBe(true)
      expect(find(els, 'terraindock--view')).toBeDefined()
      expect(els.some((x) => x.type === ViewStar)).toBe(true)
      useBuilder.setState({ quiet: false })
      els = tree(TouchControls)
      expect(find(els, 'terraindock--view')).toBeUndefined()
      expect(find(els, 'nudgebtn')).toBeUndefined()
      useBuilder.setState({ active: false, quiet: false })
    }
  })

  it('a finger outside VIEW: nothing changes (no NUDGE at your head)', () => {
    setFingerInput(true)
    const els = tree(TouchControls)
    expect(find(els, 'nudgebtn')).toBeUndefined()
    expect(has(find(els, 'touchpad')!, 'touchpad--nudge')).toBe(false)
  })
})

describe('NUDGE', () => {
  it('opens the pad, whose arrows move the cursor and whose step changes the zoom, and shuts it again', () => {
    setFingerInput(true)
    S().viewHere()
    press(find(tree(TouchControls), 'nudgebtn')!)
    expect(useNudge.getState().open).toBe(true)
    const els = tree(TouchControls)
    expect(has(find(els, 'touchpad')!, 'is-open')).toBe(true)
    expect(find(els, 'nudgebtn')!.props['aria-pressed']).toBe(true)
    // The six arrows and the step: the pad's own keys.
    for (const cell of ['away', 'up', 'toward', 'left', 'right', 'down', 'zoomout', 'zoomin']) expect(find(els, `touchpad__key--${cell}`)).toBeDefined()
    expect(find(els, 'touchpad__hub')).toBeDefined()
    const before = { ...S().cursor }
    const up = find(els, 'touchpad__key--up')!
    ;(up.props.onPointerDown as (e: unknown) => void)({ preventDefault: () => {}, stopPropagation: () => {}, pointerId: 1, currentTarget: { setPointerCapture: () => {} } })
    ;(up.props.onPointerUp as ((e: unknown) => void) | undefined)?.({ pointerId: 1 })
    const after = S().cursor
    expect(after).not.toEqual(before)
    const moved = (['x', 'y', 'z'] as const).filter((a) => after[a] !== before[a])
    expect(moved).toHaveLength(1)
    press(find(tree(TouchControls), 'nudgebtn')!)
    expect(useNudge.getState().open).toBe(false)
  })
})

describe('NUDGE for a keyboard or a screen reader', () => {
  it('a click of its own opens and shuts it; the click a press ends in, however long held, is no second toggle', () => {
    setFingerInput(true)
    S().viewHere()
    let btn = find(tree(TouchControls), 'nudgebtn')!
    ;(btn.props.onPointerDown as (e: unknown) => void)({ preventDefault: () => {}, stopPropagation: () => {}, pointerId: 3 })
    // Held two seconds, then lifted: its click carries the same pointer.
    ;(btn.props.onClick as (e: unknown) => void)({ nativeEvent: { pointerId: 3 }, detail: 1 })
    expect(useNudge.getState().open).toBe(true)
    // Enter, Space, TalkBack's double tap: a click alone (pointer -1 in Chrome).
    btn = find(tree(TouchControls), 'nudgebtn')!
    ;(btn.props.onClick as (e: unknown) => void)({ nativeEvent: { pointerId: -1 }, detail: 0 })
    expect(useNudge.getState().open).toBe(false)
    // An iPhone's tap: the press opens it, its click (another pointer id, detail 1) leaves it open.
    btn = find(tree(TouchControls), 'nudgebtn')!
    ;(btn.props.onPointerDown as (e: unknown) => void)({ preventDefault: () => {}, stopPropagation: () => {}, pointerId: 7 })
    ;(btn.props.onClick as (e: unknown) => void)({ nativeEvent: { pointerId: 1 }, detail: 1 })
    expect(useNudge.getState().open).toBe(true)
  })

  it('tells a press\'s own click from one of its own, with or without a pointer on the click', () => {
    expect(nudgeOwnClick(null, { pointerId: 3 }, 1)).toBe(false)
    expect(nudgeOwnClick(3, { pointerId: 3 }, 1)).toBe(true)
    expect(nudgeOwnClick(3, { pointerId: -1 }, 0)).toBe(false)
    // A browser whose click is a plain mouse event: a pointer's click after a press is that press's; a key's is not.
    expect(nudgeOwnClick(3, {}, 1)).toBe(true)
    expect(nudgeOwnClick(3, {}, 0)).toBe(false)
    // iOS Safari: the click after a tap carries the mouse's pointer id, not the touch's: still the tap's own.
    expect(nudgeOwnClick(3, { pointerId: 1 }, 1)).toBe(true)
  })
})

describe('CHAT, the star and GOAL in VIEW with a finger', () => {
  /** What ChatDock draws, folded, the cursor off your avatar. */
  const dock = (): El[] => tree(ChatDock)
  const isGroup = (e: El): boolean => e.type === StarGoalGroup

  it('CHAT stays on its plate and the star and GOAL stand beside it, with a mouse as with a finger', () => {
    S().viewHere()
    placeViewCursorAnyway()
    let els = dock()
    expect(els.some(isGroup)).toBe(true)
    expect(find(els, 'chatdock__chip')).toBeDefined()
    setFingerInput(true)
    els = dock()
    expect(els.some(isGroup)).toBe(true)
    expect(find(els, 'chatdock__chip')).toBeDefined()
    // With a finger the group draws no box (display: contents): the star and GOAL are guarded themselves.
    const g = els.find(isGroup)!
    expect(g.props.guardRef).toBeUndefined()
    expect((g.props.partGuards as { star: unknown; goal: unknown }).star).toBeTypeOf('function')
    expect((g.props.partGuards as { star: unknown; goal: unknown }).goal).toBeTypeOf('function')
  })

  it('the star on column 3, right of CHAT; ROUTE on the top bar in column 7, where GOAL stood beside NUDGE', () => {
    expect(rule('.app:has(.terraindock--view) .chatdock__chip.goalgroup')).toContain('display: contents;')
    const star = rule('.app:has(.terraindock--view) .goalgroup > .chip.starchip')
    expect(star).toContain('left: calc(50% - var(--dock-w) / 2 + 2 * (var(--dock-slot) + var(--dock-gap)));')
    expect(star).toContain('width: var(--dock-slot);')
    expect(rule('.terraindock__plate--star')).toContain('grid-column: 3;')
    // No GOAL in VIEW (owner, 2026-12-07, item 18): ROUTE, on the top bar.
    expect(CSS).not.toContain('.app:has(.terraindock--view) .goalgroup > .chip.goalchip')
    const route = rule('.routebtn')
    expect(route).toContain('left: calc(50% - var(--dock-w, 386px) / 2 + 6 * (var(--dock-slot, 42px) + var(--dock-gap, 2px)));')
    expect(route).toContain('bottom: var(--nudge-bottom, 60px);')
    // NUDGE's row keeps the hotbar's own gap over the row (owner, 2026-12-05: "bring the nudge row of buttons down").
    expect(rule('.app:has(.terraindock--view)')).toContain('--dock-rise: calc(var(--hotbar-bottom) - var(--dock-bottom) - var(--dock-row));')
    expect(rule('.app:has(.terraindock--view)')).toContain('--nudge-bottom: calc(var(--hotbar-bottom) + max(44px, var(--dock-slot)) + var(--dock-rise));')
    expect(rule('.nudgebtn')).toContain('bottom: var(--nudge-bottom);')
  })
})

describe('the lit VIEW in MAIN\'s VIEW slot', () => {
  it('columns 8 and 9 of the same nine-slot row, RECALL in them off your avatar, STOP in 5 (MAIN\'s STOP column), the pinned blueprint in 6, and MAIN\'s BAG in 7; HOP HERE on the top bar', () => {
    expect(rule('.app .touchops.touchops--viewdock > .touchops__commit')).toContain('grid-column: 8 / span 2;')
    expect(rule('.terraindock__btn--view')).toContain('grid-column: 8 / span 2;')
    expect(rule('.app .touchops.touchops--viewdock > .touchops__cancel')).toContain('grid-column: 5;')
    expect(rule('.terraindock__cell--stop')).toContain('grid-column: 5;')
    expect(rule('.terraindock__btn--bag')).toContain('grid-column: 7;')
    expect(rule('.app .touchops.touchops--viewdock > .touchops__cancel.touchops__recall')).toContain('grid-column: 8 / span 2;')
    expect(rule('.viewhop')).toContain('right: calc(50% - var(--dock-w, 386px) / 2);')
    expect(rule('.viewhop')).toContain('bottom: var(--nudge-bottom, 60px);')
    const row = rule('.app .touchops.touchops--viewdock')
    expect(row).toContain('grid-template-columns: repeat(9, var(--dock-slot));')
    expect(row).toContain('left: calc(50% - var(--dock-w) / 2);')
    expect(row).toContain('width: var(--dock-w);')
    // The same slot rhythm as MAIN's row.
    const main = rule('.app:has(.terrainview)'), view = rule('.app:has(.terraindock--view)')
    for (const v of ['--dock-slot', '--dock-gap', '--dock-row', '--dock-bottom', '--dock-w']) {
      const line = (b: string) => b.split('\n').find((l) => l.trim().startsWith(`${v}:`))?.trim()
      expect(line(view)).toBe(line(main))
    }
  })
})

// The touch part of item 25 (owner, 2026-12-09): a tap on the scene folded VIEW's controls where it placed no cursor (a
// placing session, a region, a spectation), and folded VIEW fell back to the old layout, its star and ROUTE over CHAT.
// App.tsx passes viewDockNow() to tapScene as it passes a mouse's click: nothing folds while VIEW's row is up.
describe('a tap never folds VIEW\'s row', () => {
  it('viewDockNow is up in VIEW and in a placing session in it, not in MAIN or the tour\'s BUILD', () => {
    S().clearFocus()
    expect(viewDockNow()).toBe(false)
    S().viewHere()
    expect(viewDockNow()).toBe(true)
    useBuilder.setState({ active: true, quiet: true })
    expect(viewDockNow()).toBe(true)
    useBuilder.setState({ active: true, quiet: false })
    expect(viewDockNow()).toBe(false)
    useBuilder.setState({ active: false, quiet: false })
    const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8')
    expect(app).toContain('tapScene(!fingerInput() || viewDockNow() ||')
  })
})

describe('a tap puts the cursor there', () => {
  it('a shard: the cursor onto its cell first, and the card once the cursor is there', () => {
    setFingerInput(true)
    S().viewHere()
    const at = { ...S().cursor, x: S().cursor.x + 5n }
    expect(shardTapMovesCursor(at)).toBe(true)
    expect(S().cursor).toEqual(at)
    // The cursor on it already: the tap is the shard's own (its card).
    expect(shardTapMovesCursor(at)).toBe(false)
  })

  it('a seed (anything but a shard) with a mouse, or outside VIEW: the card as always', () => {
    S().viewHere()
    expect(shardTapMovesCursor({ ...S().cursor, x: S().cursor.x + 5n })).toBe(false)
    S().clearFocus()
    setFingerInput(true)
    expect(shardTapMovesCursor({ ...S().cursor, x: S().cursor.x + 5n })).toBe(false)
    expect(shardTapMovesCursor({ ...S().cursor, x: S().cursor.x + 5n }, true)).toBe(false)
  })

  it('empty space or a block: the cell the scene worked out, placed once no shard claimed the click', () => {
    setFingerInput(true)
    S().viewHere()
    expect(viewTouchNow()).toBe(true)
    const to = { ...S().cursor, y: S().cursor.y + 3n }
    viewTap.pending = to
    const p = takeViewTap()
    expect(p).toEqual(to)
    expect(takeViewTap()).toBeNull()
    expect(placeViewCursor(p!)).toBe(true)
    expect(S().cursor).toEqual(to)
  })

  it('never outside VIEW', () => {
    setFingerInput(true)
    expect(viewTouchNow()).toBe(false)
    expect(placeViewCursor({ ...S().cursor, y: S().cursor.y + 3n })).toBe(false)
  })
})

describe('a mouse\'s click in VIEW puts the cursor there, as a tap does (owner, 2026-12-18)', () => {
  // "in VIEW mode, clicking somewhere with the mouse does not put my cursor there. it should, just like tapping does.
  // ALSO if I tap on a shard, the cursor should go to where i tapped but it should still show the shard chip toast".
  // The press and the let-go as the scene hears them (scene/ViewTapLayer.tsx), the shard's own click (scene/
  // WorldShards.tsx tapPlaced), then the page's tap when nothing claimed it (App.tsx onSceneTap: viewSceneTap).
  const mouse = (type: string, x: number, y: number, button = 0) => ({ pointerType: 'mouse', type, clientX: x, clientY: y, button })
  const click = (aim: () => Position | null, from = { x: 300, y: 200 }, to = { x: 303, y: 201 }): boolean => {
    viewMouseDown(mouse('pointerdown', from.x, from.y))
    return viewMouseUp(mouse('pointerup', to.x, to.y), aim)
  }
  const shard = (key: string, at: Position): WorldItem => ({ key, type: 'shard', at, plane: 0, height: 0, mine: false, shard: { id: key, name: 'Tower', unit: 0, extent: 8, mode: 'solid', vertices: [], faces: [], up: false, spin: 0, updatedAt: 0 } } as unknown as WorldItem)
  const seed = (key: string, at: Position): WorldItem => ({ key, type: 'seed', at, plane: 0, height: 0, mine: false } as unknown as WorldItem)
  let world: WorldItem[] = []
  const selectSecret = vi.fn()
  let was: Partial<ReturnType<typeof useShards.getState>>
  beforeEach(() => {
    setFingerInput(false)
    S().viewHere()
    viewTap.pending = null
    selectSecret.mockClear()
    clearShardOffer()
    const sh = useShards.getState()
    was = { drawnItems: sh.drawnItems, selectSecret: sh.selectSecret }
    useShards.setState({ drawnItems: () => world, selectSecret } as never)
  })
  afterEach(() => { useShards.setState(was as never); clearShardOffer(); viewTap.pending = null })

  it('a click on empty space or a block: the cursor goes to the cell it pointed at', () => {
    const to = { ...S().cursor, y: S().cursor.y + 3n }
    expect(click(() => to)).toBe(true)
    // Nothing on the scene claimed it: the page's tap places it.
    expect(viewSceneTap()).toBe(true)
    expect(S().cursor).toEqual(to)
  })

  it('a click on a shard: the cursor goes to the cell it hit, and the shard\'s chip shows', () => {
    const hit = { ...S().cursor, x: S().cursor.x + 5n }
    world = [shard('tower', hit)]
    click(() => hit)
    // The shard's own click comes first (it claims the click, so the page's tap never runs).
    tapPlaced('tower')
    expect(S().cursor).toEqual(hit)
    expect(useShardOffer.getState().offer?.key).toBe('tower')
    expect(selectSecret).not.toHaveBeenCalled()
  })

  it('a click on a seed opens its card at once, as ever; the cursor stays', () => {
    const at = { ...S().cursor }
    world = [seed('seed', { ...at, x: at.x + 5n })]
    click(() => ({ ...at, x: at.x + 5n }))
    tapPlaced('seed')
    expect(selectSecret).toHaveBeenCalledWith('seed')
    expect(S().cursor).toEqual(at)
  })

  it('a drag past the slop is the orbit\'s: the cursor stays', () => {
    const at = { ...S().cursor }
    expect(click(() => ({ ...at, y: at.y + 3n }), { x: 300, y: 200 }, { x: 300 + TAP_SLOP_PX + 1, y: 200 })).toBe(false)
    expect(viewSceneTap()).toBe(false)
    expect(S().cursor).toEqual(at)
  })

  it('the right button (the pan) is no click', () => {
    const at = { ...S().cursor }
    viewMouseDown(mouse('pointerdown', 300, 200, 2))
    expect(viewMouseUp(mouse('pointerup', 300, 200, 2), () => ({ ...at, y: at.y + 3n }))).toBe(false)
    expect(S().cursor).toEqual(at)
  })

  it('a click that moved the cursor still folds the CHAT where it covers the pad, as a click on the scene did', () => {
    const off = linkChatAndPad(() => true)
    try {
      useChat.getState().setOpen(true)
      click(() => ({ ...S().cursor, y: S().cursor.y + 3n }))
      expect(viewSceneTap()).toBe(true)
      expect(useChat.getState().open).toBe(false)
    } finally { off(); useChat.getState().setOpen(false) }
  })

  it('never outside VIEW, nor in a placing session (the cards keep the cursor, as for a finger)', () => {
    S().clearFocus()
    expect(viewClickNow()).toBe(false)
    expect(click(() => ({ ...S().cursor, y: S().cursor.y + 3n }))).toBe(false)
    S().viewHere()
    useBuilder.setState({ active: true, quiet: true })
    try {
      const at = { ...S().cursor }
      expect(click(() => ({ ...at, y: at.y + 3n }))).toBe(false)
      expect(shardTapMovesCursor({ ...at, x: at.x + 5n }, true)).toBe(false)
      expect(S().cursor).toEqual(at)
    } finally { useBuilder.setState({ active: false, quiet: false }) }
  })
})

describe('the plane on the compass', () => {
  it('in VIEW and in first person alike only the letter on the compass\'s corner, never a plate (owner, 2026-12-05)', () => {
    setFingerInput(true)
    S().viewHere()
    const view = renderToString(createElement(PlaneChip))
    expect(view).toContain('planeletter')
    expect(view).not.toContain('planechip')
    S().clearFocus()
    useCyberspace.setState({ walking: true })
    const html = renderToString(createElement(PlaneChip))
    useCyberspace.setState({ walking: false })
    expect(html).toContain('planeletter')
    expect(html).not.toContain('planechip')
  })
})

describe('GOAL only in VIEW, and only with the cursor off your avatar', () => {
  it('follows the rule as the cursor moves', () => {
    expect(goalButtonState(S(), null)).toBeNull()
    useCyberspace.setState({ cursor: { ...S().position, x: S().position.x + 4n } })
    // Off your avatar but not in VIEW: hidden.
    expect(goalButtonState(S(), null)).toBeNull()
    S().cancel()
    S().viewHere()
    expect(goalButtonState(S(), null)).toBeNull()
    setFingerInput(true)
    placeViewCursor({ ...S().cursor, x: S().cursor.x + 4n })
    expect(goalButtonState(S(), null)).not.toBeNull()
  })
})

describe('the SCAN toggle in VIEW, by touch and with a mouse (owner, 2026-12-03: "I still don\'t see scan controls")', () => {
  /** Every element under `el`, itself included. */
  const under = (el: El): El[] => tree(() => el)

  it('a mouse in VIEW: SCAN over the row\'s right end, as with a finger (hud-style-3: VIEW\'s layout is MAIN\'s), and turns SCAN on and off with VIEW kept', () => {
    setFingerInput(false)
    S().viewHere()
    const els = tree(TouchControls)
    const visor = find(els, 'scanvisor')
    expect(visor).toBeDefined()
    expect(under(find(els, 'touchops')!).some((x) => has(x, 'scanvisor'))).toBe(false)
    press(visor!)
    expect(useScan.getState().active).toBe(true)
    expect(S().viewing()).toBe(true)
    const on = find(tree(TouchControls), 'scanvisor')!
    expect(has(on, 'is-on')).toBe(true)
    press(on)
    expect(useScan.getState().active).toBe(false)
    expect(S().viewing()).toBe(true)
  })

  it('a finger in VIEW: SCAN over the row\'s right end, out of the row, as before', () => {
    setFingerInput(true)
    S().viewHere()
    const els = tree(TouchControls)
    const visor = find(els, 'scanvisor')!
    expect(under(find(els, 'touchops')!).some((x) => has(x, 'scanvisor'))).toBe(false)
    press(visor)
    expect(useScan.getState().active).toBe(true)
  })
})
