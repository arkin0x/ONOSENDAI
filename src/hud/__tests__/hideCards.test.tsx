/**
 * hideCards.test.tsx - the placing cards (the HIDE / PLACE overlay), the owner's five asks of 2026-12-05:
 *   - "scan goes away during hide overlay": SCAN's visor stands down while the cards are up, and comes back;
 *   - "the 'move' card should have all 6 degrees of movement like the nudge buttons. then we can get rid of the NUDGE
 *     button altogether during hide": the MOVE card's six arrows step the cursor exactly as NUDGE's pad does, and NUDGE
 *     (with its pad) stands down while the cards are up; over MAIN they step the aim, which then stays where they put it;
 *   - "if i press the person button, the old controls and layout return": RECALL in a placing session keeps VIEW, its
 *     row and the cards;
 *   - "the return icon is a person. it should be like an undo arrow": RECALL wears lucide Undo2.
 * The gap under the cards is measured in a real browser (hideCardsLayout.test.tsx).
 */

import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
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
// A portal build's PORTAL card, when a test asks for one (SELECT); the real cards otherwise.
// The one placing layout, or the old dock (a short screen on its side): terrain/placingLayout.ts.
const dock = vi.hoisted(() => ({ old: false }))
vi.mock('../../terrain/placingLayout', () => ({ usePlacingLayout: () => !dock.old }))
const portal = vi.hoisted(() => ({ on: false }))
vi.mock('../deploy/portalCards', async (orig) => {
  const real = await orig<typeof import('../deploy/portalCards')>()
  return { ...real, usePortalCards: (o: Parameters<typeof real.usePortalCards>[0]) => (portal.on ? [{ id: 'portal', label: 'PORTAL', icon: () => null, art: 'step', body: 'SELECT' }, { id: 'portalname', label: 'PORTAL NAME', icon: () => null, art: 'step', body: 'NAME' }] : real.usePortalCards(o)) }
})
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { Undo2, UserRound } from 'lucide-react'
import { TouchControls } from '../TouchControls'
import { DeployBar } from '../DeployBar'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useShards } from '../../store/useShards'
import { useScan } from '../../store/useScan'
import { useWalk } from '../../store/useWalk'
import { useNudge } from '../../store/nudge'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useViewToggle } from '../../store/viewToggle'
import { currentPadMode, recall } from '../../store/padMode'
import { aimHeld, stepCursor } from '../../store/cursorStep'
import { endMainPlacing, followCross } from '../../store/mainPlace'
import { usePortalDraft } from '../../store/portalDraft'
import { useWorkshop } from '../../store/useWorkshop'
import { cursorDistance, useHotbarReturn } from '../../store/hotbarPlace'
import { setFingerInput } from '../../hooks/useFingerInput'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import type { Position } from '../../lib/space'

const S = () => useCyberspace.getState()

type El = ReactElement<Record<string, unknown> & { className?: string; children?: ReactNode }>

/**
 * Every element `C` draws, its hooks run inside a render; the deploy bar's inner component (DeployBarOpen) drawn in
 * the same render, and each deploy card's body (a prop the cards draw) walked too.
 */
function tree(C: () => ReactNode): El[] {
  const els: El[] = []
  renderToString(createElement(() => {
    const walk = (n: ReactNode): void => {
      if (Array.isArray(n)) { n.forEach(walk); return }
      if (!isValidElement(n)) return
      const el = n as El
      els.push(el)
      if (typeof el.type === 'function' && el.type.name === 'DeployBarOpen') walk((el.type as (p: unknown) => ReactNode)(el.props))
      walk(el.props.children)
      const cards = (el.props as { cards?: Array<{ body: ReactNode }> }).cards
      if (Array.isArray(cards)) for (const c of cards) walk(c.body)
    }
    walk(C())
    return null
  }))
  return els
}
/** Every element under `el`. */
function under(el: El): El[] {
  const out: El[] = []
  const walk = (n: ReactNode): void => {
    if (Array.isArray(n)) { n.forEach(walk); return }
    if (!isValidElement(n)) return
    out.push(n as El)
    walk((n as El).props.children)
  }
  walk(el.props.children)
  return out
}
const has = (el: El, cls: string): boolean => (el.props.className ?? '').split(' ').includes(cls)
const find = (els: El[], cls: string): El | undefined => els.find((x) => has(x, cls))
const all = (els: El[], cls: string): El[] => els.filter((x) => has(x, cls))
const ev = { preventDefault: () => {}, stopPropagation: () => {}, pointerId: 1, clientX: 0, clientY: 0, currentTarget: { setPointerCapture: () => {} } }
/** A tap on a button: down and up, as a finger gives it (the pad fires on down, the cards' scroll-safe keys on up). */
function tap(b: El): void {
  ;(b.props.onPointerDown as (e: unknown) => void)(ev)
  ;(b.props.onPointerUp as ((e: unknown) => void) | undefined)?.(ev)
}
const delta = (a: Position, b: Position): string => `${b.x - a.x},${b.y - a.y},${b.z - a.z}`

beforeEach(async () => {
  useWalk.getState().exit()
  useShards.getState().cancelDeploy()
  useBuilder.getState().exit()
  useScan.getState().exit()
  S().clearFocus()
  await placeSpawn()
  S().cancel()
  useCyberspace.setState({ scaleExp: 0, placeAim: null })
  useNudge.setState({ open: false })
  // Past the tour, so a placement is VIEW's quiet session (store/placeSession.ts), as the owner has it.
  useNewcomer.setState({ record: { seen: [] } })
  S().viewHere()
  useViewToggle.setState({ fromMain: true })
  useCyberspace.setState({ cursor: { ...S().cursor, x: S().cursor.x + 4n } })
})
afterEach(() => {
  useShards.getState().cancelDeploy()
  useBuilder.getState().exit()
  endMainPlacing()
  setFingerInput(false)
  S().clearFocus()
})

/** A message lined up in VIEW: the cards up over VIEW's row, the Builder's quiet session under them. */
function lineUp(): void {
  useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
  if (!useBuilder.getState().active || !useBuilder.getState().quiet) throw new Error('the placement is not a quiet session')
}

describe('the return button wears an undo arrow (owner, 2026-12-05: "the return icon is a person. it should be like an undo arrow")', () => {
  it('RECALL on VIEW\'s row draws lucide Undo2, never the person', () => {
    for (const finger of [true, false]) {
      setFingerInput(finger)
      const recallBtn = find(tree(TouchControls), 'touchops__cancel')!
      expect(recallBtn).toBeDefined()
      const kinds = under(recallBtn).map((i) => i.type)
      expect(kinds).toContain(Undo2)
      expect(kinds).not.toContain(UserRound)
    }
  })

  it('no control in the touch controls draws the person any more', () => {
    const src = readFileSync(new URL('../TouchControls.tsx', import.meta.url), 'utf8')
    expect(src).not.toMatch(/\bUserRound\b/)
    expect(src).toMatch(/import \{[^}]*\bUndo2\b[^}]*\} from 'lucide-react'/)
  })
})

describe('the cards up in VIEW: SCAN and NUDGE stand down (owner, 2026-12-05)', () => {
  it('no NUDGE, no pad, no SCAN visor while the cards are up, a finger or a mouse; all back once they close', () => {
    for (const finger of [true, false]) {
      setFingerInput(finger)
      let els = tree(TouchControls)
      expect(find(els, 'nudgebtn')).toBeDefined()
      expect(find(els, 'scanvisor')).toBeDefined()
      useNudge.setState({ open: true })
      lineUp()
      els = tree(TouchControls)
      expect(find(els, 'nudgebtn')).toBeUndefined()
      expect(find(els, 'scanvisor')).toBeUndefined()
      expect(has(find(els, 'touchpad')!, 'is-open')).toBe(false)
      // The row stays VIEW's, marked for the cards to stand on it (styles.css "Placing").
      expect(has(find(els, 'terraindock--view')!, 'terraindock--placing')).toBe(true)
      expect(has(find(els, 'touchops')!, 'touchops--viewdock')).toBe(true)
      useShards.getState().cancelDeploy()
      useBuilder.getState().exit()
      S().viewHere()
      useViewToggle.setState({ fromMain: true })
      els = tree(TouchControls)
      expect(find(els, 'nudgebtn')).toBeDefined()
      expect(find(els, 'scanvisor')).toBeDefined()
      expect(has(find(els, 'terraindock--view')!, 'terraindock--placing')).toBe(false)
    }
  })
})

describe('the MOVE card has NUDGE\'s six arrows', () => {
  it('in NUDGE\'s places, each stepping the cursor exactly as the same key of NUDGE\'s pad does, each printing the key that steps it there', () => {
    setFingerInput(true)
    // NUDGE's pad first, the cards down.
    useNudge.setState({ open: true })
    const padEls = tree(TouchControls)
    const order = ['away', 'up', 'toward', 'left', 'down', 'right'] as const
    const pad: Record<string, string> = {}
    const padHints: Record<string, unknown> = {}
    for (const cell of order) {
      const key = find(padEls, `touchpad__key--${cell}`)!
      const start = { ...S().cursor }
      tap(key)
      pad[cell] = delta(start, S().cursor)
      useCyberspace.setState({ cursor: start })
      padHints[cell] = under(key).find((c) => has(c, 'touchpad__keyhint'))?.props.children
    }
    useNudge.setState({ open: false })
    // Every one of the six moves somewhere, and no two the same.
    expect(Object.values(pad).every((d) => d !== '0,0,0')).toBe(true)
    expect(new Set(Object.values(pad)).size).toBe(6)
    // The cards up: the MOVE card first, with the same six.
    lineUp()
    const cardEls = tree(() => DeployBar({ pad: true }))
    const keys = all(cardEls, 'dmove__key').filter((k) => k.props['data-cell'])
    // In NUDGE's places (owner, 2026-12-19, #1263's swap undone): FAR, up, NEAR over left, down, right.
    expect(keys.map((k) => k.props['data-cell'])).toEqual(['away', 'up', 'toward', 'left', 'down', 'right'])
    // NUDGE's pad prints the keys that step each with it open: W and S up and down, R and F into the screen
    // and out of it (owner, 2026-12-20).
    expect(padHints).toEqual({ up: 'W', away: 'R', down: 'S', left: '←', toward: 'F', right: '→' })
    // The cards shut NUDGE, so there R and F fly and W and S fly: up and down print the arrow keys, FAR and NEAR nothing.
    const cardHints: Record<string, unknown> = { up: '↑', away: undefined, down: '↓', left: '←', toward: undefined, right: '→' }
    for (const key of keys) {
      const cell = key.props['data-cell'] as string
      const start = { ...S().cursor }
      tap(key)
      expect(delta(start, S().cursor), cell).toBe(pad[cell])
      useCyberspace.setState({ cursor: start })
      // The key printed under it (shown with a mouse only, styles.css .dmove__keyhint).
      const hint = under(key).find((c) => has(c, 'dmove__keyhint'))
      expect(hint?.props.children, cell).toBe(cardHints[cell])
    }
    // NEAR and FAR are gone (owner, 2026-12-07: "they are useless"), and so is the distance from your avatar (owner,
    // 2026-12-11: "We don't need the 'away from avatar' text+count, that is useless").
    const words = renderToString(createElement(DeployBar, { pad: true }))
    expect(words).not.toContain('>NEAR<')
    expect(words).not.toContain('>FAR<')
    expect(words).not.toContain('AWAY')
    expect(words).not.toContain('from your avatar')
  })

  it('the zoom in NUDGE\'s order: + coarser, the scale (back to 2^0) and − finer (owner, 2026-12-07, 2026-12-11)', () => {
    lineUp()
    S().adjustScale(3 - S().scaleExp)
    const zoom = (): El[] => all(tree(() => DeployBar({ pad: true })), 'dmove__zoom')
    expect(zoom().map((k) => k.props['aria-label'])).toEqual(['Coarser scale', 'Scale 2^3. Reset to 2^0', 'Finer scale'])
    tap(zoom()[2])
    expect(S().scaleExp).toBe(2)
    tap(zoom()[0])
    expect(S().scaleExp).toBe(3)
    tap(zoom()[1])
    expect(S().scaleExp).toBe(0)
    // At 2^0, nothing finer and nothing to reset.
    expect(zoom().map((k) => !!k.props.disabled)).toEqual([false, true, true])
  })

  it('the − key prints E only where E zooms: on the old dock, never in the one placing layout, where E is HIDE (review of #1348)', () => {
    setFingerInput(false)
    lineUp()
    const hint = (): unknown => under(all(tree(() => DeployBar({ pad: true })), 'dmove__zoom')[2]).find((c) => has(c, 'dmove__keyhint'))?.props.children
    // The one placing layout, whatever lined it up: E presses HIDE, so the − prints none.
    expect(hint()).toBeUndefined()
    dock.old = true
    try {
      // The old dock (a short screen on its side): E zooms, and says so; from the hotbar, E is HIDE again.
      expect(hint()).toBe('E')
      useHotbarReturn.setState({ on: true })
      expect(hint()).toBeUndefined()
    } finally {
      dock.old = false
      useHotbarReturn.setState({ on: false, terrainFrom: null })
    }
  })

  it('over MAIN, which stays at 2^0, the zoom stands hidden in its place and does nothing (review)', () => {
    const you = { ...S().position }
    useCyberspace.setState({ placeAim: { x: you.x + 3n, y: you.y, z: you.z }, cursor: { ...you } })
    useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
    S().adjustScale(-S().scaleExp)
    try {
      const els = tree(() => DeployBar({ pad: true }))
      expect(has(find(els, 'dmove--zoom')!, 'dmove--away')).toBe(true)
      const keys = all(els, 'dmove__zoom')
      expect(keys.every((k) => k.props.disabled === true)).toBe(true)
      for (const k of keys) tap(k)
      expect(S().scaleExp).toBe(0)
    } finally {
      endMainPlacing()
    }
  })

  it('over MAIN they step the aim, never the walker, and the aim then stays where they put it until the cards close', () => {
    const you = { ...S().position }
    const aim = { x: you.x + 3n, y: you.y, z: you.z }
    useCyberspace.setState({ placeAim: aim, cursor: { ...you } })
    useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
    stepCursor('up')
    const now = S().placeAim!
    expect(delta(aim, now)).not.toBe('0,0,0')
    expect(S().cursor).toEqual(you)
    expect(aimHeld()).toBe(true)
    // The cross where it was does not take it back (the cross letting go is store/mainPlace.ts's: mainPlace.test.tsx).
    followCross(aim)
    expect(S().placeAim).toEqual(now)
    // The distance reads the aim over MAIN too.
    expect(cursorDistance()).toBeGreaterThan(0)
    expect(S().cursor).toEqual(you)
    endMainPlacing()
    expect(aimHeld()).toBe(false)
    expect(S().placeAim).toBeNull()
  })
})

describe('STEP zooms out at the zoom while placing (review of #1149: NUDGE\'s + and − stand down under the cards)', () => {
  it('on a phone, STEP\'s + at the zoom zooms out, so a bigger step is one tap away; below the zoom it coarsens the step', () => {
    setFingerInput(true)
    useCyberspace.setState({ scaleExp: 3 })
    lineUp()
    const stepKey = (label: RegExp): El => all(tree(() => DeployBar({ pad: true })), 'dcard__step').find((b) => label.test(String(b.props['aria-label'])))!
    const plus = (): El => stepKey(/^(Coarser step|Bigger steps)/)
    const minus = (): El => stepKey(/^Finer step/)
    // At the zoom: + is open (it used to stop here), and zooms out a size, the step with it.
    expect(plus().props.disabled).toBe(false)
    tap(plus())
    expect(S().scaleExp).toBe(4)
    expect(S().buildStep).toBeNull()
    tap(plus())
    expect(S().scaleExp).toBe(5)
    // − makes the step finer and leaves the zoom where it is; + then coarsens the step back up to the zoom first.
    tap(minus())
    tap(minus())
    expect(S().scaleExp).toBe(5)
    expect(S().buildStep).toBe(3)
    tap(plus())
    expect(S().scaleExp).toBe(5)
    expect(S().buildStep).toBe(4)
    tap(plus())
    tap(plus())
    expect(S().scaleExp).toBe(6)
    // Nothing on the pad brings back NUDGE's zoom keys meanwhile.
    expect(find(tree(TouchControls), 'nudgebtn')).toBeUndefined()
  })
})

describe('the MOVE card in AIM into a chest and in portal SELECT (review of #1149: no way to step the cursor there)', () => {
  const sixIn = (): string[] => all(tree(() => DeployBar({ pad: true })), 'dmove__key').filter((k) => k.props['data-cell']).map((k) => k.props['data-cell'] as string)
  // NUDGE's places (owner, 2026-12-19): FAR, up, NEAR over left, down, right.
  const order = ['away', 'up', 'toward', 'left', 'down', 'right']
  afterEach(() => { portal.on = false; usePortalDraft.setState({ selecting: null }) })

  it('AIM into a chest: the MOVE card first, its six arrows stepping the cursor', () => {
    setFingerInput(true)
    useWorkshop.setState({ shards: [{ id: 'lantern-1', name: 'Lantern', unit: 0, extent: 4, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], up: false, spin: 0 } as never] })
    useShards.setState({ pending: { type: 'shard', shardId: 'lantern-1', intoChest: { draft: { name: 'Box', lock: null, requires: '', contents: [] }, contentIndex: 0 } } as never })
    expect(useBuilder.getState()).toMatchObject({ active: true, quiet: true })
    expect(find(tree(TouchControls), 'nudgebtn')).toBeUndefined()
    expect(sixIn()).toEqual(order)
    const start = { ...S().cursor }
    tap(all(tree(() => DeployBar({ pad: true })), 'dmove__key')[1]!)
    expect(delta(start, S().cursor)).not.toBe('0,0,0')
  })

  it('portal SELECT: MOVE and STEP beside the PORTAL card, as placing has them (owner, 2026-12-18), its arrows stepping the cursor that picks where the portal leads', () => {
    setFingerInput(true)
    portal.on = true
    lineUp()
    const there = { ...S().cursor }
    usePortalDraft.setState({ selecting: { at: there, plane: S().plane, cursor: there, buildStep: null, height: 4, heightAuto: false } })
    const els = tree(() => DeployBar({ pad: true }))
    const deck = els.find((e) => Array.isArray((e.props as { cards?: unknown }).cards))!
    expect(((deck.props as { cards: Array<{ id: string }> }).cards).map((c) => c.id)).toEqual(['reach', 'step', 'portal'])
    expect(sixIn()).toEqual(order)
    const start = { ...S().cursor }
    tap(all(els, 'dmove__key')[3]!)
    expect(delta(start, S().cursor)).not.toBe('0,0,0')
  })
})

describe('the return button while placing keeps the cards and VIEW (owner, 2026-12-05: "the old controls and layout return. this should not happen")', () => {
  it('RECALL brings the ghost home and VIEW, its row and the cards stay', () => {
    setFingerInput(true)
    lineUp()
    const pending = useShards.getState().pending
    expect(currentPadMode()).toBe('view')
    // Off you, RECALL shows, in VIEW's slot (owner, 2026-12-07, item 20), so no VIEW is drawn.
    useCyberspace.setState({ cursor: { ...S().position, x: S().position.x + 3n } })
    const row = tree(TouchControls)
    expect(has(find(row, 'touchops__cancel')!, 'touchops__away')).toBe(false)
    expect(has(find(row, 'touchops__cancel')!, 'touchops__recall')).toBe(true)
    expect(find(row, 'is-view')).toBeUndefined()
    recall()
    expect(S().viewing()).toBe(true)
    expect(currentPadMode()).toBe('view')
    expect(useBuilder.getState()).toMatchObject({ active: true, quiet: true })
    expect(useShards.getState().pending).toBe(pending)
    expect(S().cursor).toEqual(S().position)
    const els = tree(TouchControls)
    expect(find(els, 'terraindock--view')).toBeDefined()
    expect(has(find(els, 'touchops')!, 'touchops--viewdock')).toBe(true)
    // No old pad: the pad stays NUDGE's, shut. With the cursor on you there is no RECALL (owner, 2026-12-07: "the recall
    // button is hidden while the cursor is on the avatar"): VIEW's slot is VIEW's again, and VIEW, which cannot go back
    // with a placement lined up, stands hidden in it ("remove view from the hide overlay").
    expect(has(find(els, 'touchpad')!, 'touchpad--nudge')).toBe(true)
    expect(find(els, 'touchops__cancel')).toBeUndefined()
    expect(has(find(els, 'is-view')!, 'touchops__away')).toBe(true)
    expect(find(els, 'is-view')!.props['aria-hidden']).toBe(true)
  })

  it('and, as VIEW\'s own RECALL does, the pin and the queued RETURN views go', () => {
    lineUp()
    useCyberspace.setState({ pin: { position: { ...S().position, x: S().position.x + 9n }, plane: 0, scaleExp: 0, label: 'there' } as never })
    useShards.getState().setNearbyReturn({ position: { ...S().position }, plane: 0 } as never)
    recall()
    expect(S().pin).toBeNull()
    expect(useShards.getState().nearbyReturn).toBeNull()
    expect(S().viewing()).toBe(true)
  })

  it('so does X (the keyboard\'s RECALL goes through the Builder\'s own way home)', () => {
    lineUp()
    useBuilder.getState().toAvatar()
    expect(S().viewing()).toBe(true)
    expect(currentPadMode()).toBe('view')
    expect(useBuilder.getState()).toMatchObject({ active: true, quiet: true })
  })
})
