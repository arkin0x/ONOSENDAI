/**
 * walkPad.test.tsx - WALK's own pad (arkinox, 2026-11-02) and the mode
 * button's ring on screen.
 *
 * - No scale keys in WALK: FAR, up and NEAR are one FORWARD; down is
 *   BACKWARD; + and the 2^ readout are JUMP; - is DOWN.
 * - Each key takes the step its keyboard key takes (lib/walkKeys.ts), so the
 *   pad and the keys cannot disagree: pressed from the same place, they land
 *   on the same place.
 * - The commit slot reads HOP (lit as COMMIT), VIEW or BUILD (lit white),
 *   and pressing it goes on round the ring. WALK is a toggle in RECALL's
 *   slot (arkinox, 2026-11-12): dim with the cursor on your avatar in HOP,
 *   VIEW or BUILD, lit in WALK beside the dim mode it came from, either of
 *   them going back to that mode; STOP while steps wait on their proofs;
 *   RECALL with the cursor off your avatar, staying in the mode.
 * - HOP and VIEW keep the pad they had.
 * - With the chain status strip up the commit block is a row taller, and the
 *   pad is lifted by that row wherever the block is drawn, BUILD included
 *   (review of #588: RECALL and BUILD stood over the scale keys). While
 *   spectating the SPECTATING bar holds that corner, so BUILD draws no block.
 */

import { DOUBLE_PRESS_MS, pressDown, resetDownPresses } from '../../store/downGravity'
import { setModeOn, updateModes } from '../../store/modeOrder'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
  // No relay is ever dialed from here: a socket that never opens.
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
  // The pad's hold-to-repeat timers.
  ;(globalThis as { window?: unknown }).window ??= globalThis
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

// A spectated avatar with nothing on the relay: the scene watches their spawn.
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))

// A server render reads a zustand store's initial state; here each hook reads
// the live state, as a mounted component does.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { TouchControls } from '../TouchControls'
import { useMenuIsOpen } from '../../hooks/useMenuOpen'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useScan } from '../../store/useScan'
import { useWalk } from '../../store/useWalk'
import { useShards } from '../../store/useShards'
import { useViewFly } from '../../lib/viewFly'
import { walkKeyDown, walkKeysReleased } from '../../hooks/useKeyboard'
import { setFingerInput } from '../../hooks/useFingerInput'
import { currentPadMode } from '../../store/padMode'
import { viewEarth } from '../HyperspacePanel'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { spectate, stopSpectating } from '../../lib/spectator'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { useTutorialSwitch } from '../../tutorial/gate'

const S = () => useCyberspace.getState()

type Btn = ReactElement<{ className?: string; title?: string; disabled?: boolean; 'aria-pressed'?: boolean; children?: ReactNode; onPointerDown?: (e: unknown) => void; onPointerUp?: () => void }>

/** Every element TouchControls draws itself, its hooks run inside a render. */
function drawn(): Btn[] {
  let out: ReactNode = null
  renderToString(createElement(() => { out = TouchControls(); return null }))
  const all: Btn[] = []
  const walk = (n: ReactNode): void => {
    if (Array.isArray(n)) { n.forEach(walk); return }
    if (!isValidElement(n)) return
    all.push(n as Btn)
    walk((n as Btn).props.children)
  }
  walk(out)
  return all
}
const keys = (): Btn[] => drawn().filter((b) => b.props.className?.split(' ').includes('touchpad__key'))
const cells = (): string[] => keys().map((b) => /touchpad__key--(\S+)/.exec(b.props.className ?? '')?.[1] ?? '')
const find = (cls: string): Btn => {
  const b = drawn().find((x) => x.props.className?.split(' ').includes(cls))
  if (!b) throw new Error(`no ${cls}`)
  return b
}
/**
 * A press and its lift. The lift goes to the button as it is drawn after the press (found again by its key), as a
 * browser's would: a press can change the button's face and handlers (DOWN and GRAVITY), and the lift must reach the
 * new ones (review of #1083: the old helper let go with the old handlers and hid a stranded repeat timer).
 */
const press = (b: Btn): void => {
  b.props.onPointerDown?.({ preventDefault: () => {}, stopPropagation: () => {}, clientX: 0, clientY: 0 })
  const now = b.key == null ? b : drawn().find((x) => x.key === b.key && x.type === b.type) ?? b
  now.props.onPointerUp?.()
}
const keyDown = (code: string): void => {
  // One key at a time, each let go before the next: none is held into a diagonal.
  walkKeysReleased()
  walkKeyDown({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })
}

beforeEach(async () => {
  stopSpectating()
  useCyberspace.setState({ held: false })
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle' })
  useWalk.getState().exit()
  useBuilder.getState().exit()
  useScan.getState().exit()
  S().clearFocus()
  await placeSpawn()
  S().cancel()
  useWalk.getState().setGravity(false)
  useWalk.getState().setHardGravity(false)
  // A DOWN press in one test is never the first half of a double press in the next (store/downGravity.ts).
  resetDownPresses()
})

describe('the WALK pad', () => {
  it('DOWN wears GRAVITY and its key, Z, while gravity is on, and C as DOWN while it is off, with the tour on or off (owner, 2026-12-03: DOWN doubles as GRAVITY)', () => {
    useWalk.getState().enter()
    const was = useTutorialSwitch.getState().value
    const hint = (b: Btn): unknown => (b.props.children as ReactNode[]).find((k) => isValidElement(k) && (k as Btn).props.className === 'touchpad__keyhint')
    try {
      // Over nothing: Hard Mode Gravity keeps it on (store/useWalk.ts gravityOffOverVoid).
      useWalk.getState().setHardGravity(true)
      for (const value of [false, true]) {
        useTutorialSwitch.setState({ value })
        useWalk.getState().setGravity(true)
        expect((hint(find('touchpad__key--down')) as Btn).props.children, `tour ${value ? 'on' : 'off'}`).toBe('Z')
        useWalk.getState().setGravity(false)
        expect((hint(find('touchpad__key--down')) as Btn).props.children).toBe('C')
      }
    } finally {
      useTutorialSwitch.setState({ value: was })
    }
  })

  it('has JUMP and DOWN, no GRAVITY chip (DOWN is its other face), no level keys (the stick took their place, owner 2026-11-28), and no scale keys or readout', () => {
    useWalk.getState().enter()
    expect(cells()).toEqual(['jump', 'down'])
    expect(drawn().some((b) => b.props.className === 'touchpad__hub')).toBe(false)
    expect(drawn().some((b) => /touchpad__key--(forward|backward|left|right)\b/.test(b.props.className ?? ''))).toBe(false)
    // JUMP and DOWN wear their words under lucide icons.
    const sub = (cls: string): unknown => (find(cls).props.children as ReactNode[]).find((k) => isValidElement(k) && (k as Btn).props.className === 'touchpad__sub')
    expect((sub('touchpad__key--jump') as Btn).props.children).toBe('JUMP')
    expect((sub('touchpad__key--down') as Btn).props.children).toBe('DOWN')
  })

  it('the walk pad\'s box holds the stick\'s resting place with a finger, and W A S D with a mouse or keys (hooks/useFingerInput.ts)', () => {
    useWalk.getState().enter()
    const isType = (name: string) => (b: Btn): boolean => typeof b.type === 'function' && (b.type as { name?: string }).name === name
    setFingerInput(true)
    const home = drawn().find(isType('WalkStickHome'))
    expect(home).toBeTruthy()
    expect((home!.props as { finger?: boolean }).finger).toBe(true)
    expect(drawn().some(isType('WalkStickZone'))).toBe(true)
    setFingerInput(false)
    expect((drawn().find(isType('WalkStickHome'))!.props as { finger?: boolean }).finger).toBe(false)
    // No stick zone with a mouse: WASD walks.
    expect(drawn().some(isType('WalkStickZone'))).toBe(false)
    useWalk.getState().exit()
    setFingerInput(true)
    expect(drawn().some(isType('WalkStickZone'))).toBe(false)
    expect(drawn().some(isType('WalkStickHome'))).toBe(false)
  })

  it('the stick works with the menu open (owner, 2026-11-29: "the move joystick doesnt work with the menu open"): the zone stays, kept to the scene by the stylesheet', () => {
    const isType = (name: string) => (b: Btn): boolean => typeof b.type === 'function' && (b.type as { name?: string }).name === name
    setFingerInput(true)
    useWalk.getState().enter()
    useMenuIsOpen.setState({ open: true })
    try {
      expect(drawn().some(isType('WalkStickZone'))).toBe(true)
      expect(drawn().some(isType('WalkStickHome'))).toBe(true)
    } finally {
      useMenuIsOpen.setState({ open: false })
      useWalk.getState().exit()
    }
  })

  // Each key from a fresh WALK at the same head, against its keyboard key.
  const pairs: Array<[string, string]> = [
    ['touchpad__key--jump', 'Space'],
    ['touchpad__key--jump', 'KeyR'],
    ['touchpad__key--down', 'KeyC'],
    ['touchpad__key--down', 'KeyF'],
  ]
  for (const [cls, code] of pairs) {
    it(`${cls.replace('touchpad__key--', '').toUpperCase()} steps where ${code} does`, () => {
      const home = { ...S().position }
      useWalk.getState().enter()
      keyDown(code)
      const byKey = { ...S().cursor }
      useWalk.getState().exit()
      expect(byKey).not.toEqual(home)

      useWalk.getState().enter()
      press(find(cls))
      expect(S().cursor).toEqual(byKey)
      useWalk.getState().exit()
    })
  }

  it('JUMP and DOWN are opposite', () => {
    const home = S().position
    const delta = (cls: string): bigint[] => {
      useWalk.getState().enter()
      press(find(cls))
      const c = S().cursor
      useWalk.getState().exit()
      return [c.x - home.x, c.y - home.y, c.z - home.z]
    }
    expect(delta('touchpad__key--down')).toEqual(delta('touchpad__key--jump').map((d) => -d))
  })

  it('under gravity DOWN reads GRAVITY, lit, and a tap turns gravity off; off, it is DOWN, and a quick double press turns gravity on', () => {
    useWalk.getState().enter()
    resetDownPresses()
    // Over nothing: Hard Mode Gravity keeps it on (store/useWalk.ts gravityOffOverVoid).
    useWalk.getState().setHardGravity(true)
    useWalk.getState().setGravity(true)
    const down = (): Btn => find('touchpad__key--down')
    const sub = (): unknown => ((down().props.children as ReactNode[]).find((k) => isValidElement(k) && (k as Btn).props.className === 'touchpad__sub') as Btn).props.children
    expect(sub()).toBe('GRAVITY')
    expect(String(down().props.className)).toContain('is-gravity')
    expect(down().props.title).toBe('Gravity is on. Tap to turn it off (Z)')
    expect(find('touchpad__key--jump').props.title).toBe('Jump (Space or R). Press again in the air to double jump.')
    press(down())
    expect(useWalk.getState().gravity).toBe(false)
    expect(sub()).toBe('DOWN')
    expect(String(down().props.className)).not.toContain('is-gravity')
    expect(down().props.title).toBe('Down one cell (C). Double press to turn gravity on (Z)')
    // One press is a step down, as ever; a second within DOUBLE_PRESS_MS turns gravity on and is no step.
    const t0 = 10_000
    expect(pressDown(t0)).toBe('step')
    expect(useWalk.getState().gravity).toBe(false)
    expect(pressDown(t0 + DOUBLE_PRESS_MS - 1)).toBe('gravity')
    expect(useWalk.getState().gravity).toBe(true)
    // Two presses further apart are two steps.
    useWalk.getState().setGravity(false)
    resetDownPresses()
    expect(pressDown(t0)).toBe('step')
    expect(pressDown(t0 + DOUBLE_PRESS_MS + 1)).toBe('step')
    expect(useWalk.getState().gravity).toBe(false)
    resetDownPresses()
  })

  it('through the button itself: GRAVITY is one press that never repeats, a double press of DOWN turns gravity on, a stray third tap and DOWN, JUMP, DOWN do nothing to it (review of #1083)', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] })
    try {
      useWalk.getState().enter()
      resetDownPresses()
      useWalk.getState().setHardGravity(true)
      useWalk.getState().setGravity(true)
      const down = (): Btn => find('touchpad__key--down')
      expect(down().props['aria-pressed']).toBe(true)
      // One tap turns it off, and held or not, nothing fires again: turned back on (Z, the menu, the tour), it stays on.
      press(down())
      expect(useWalk.getState().gravity).toBe(false)
      expect(down().props['aria-pressed']).toBeUndefined()
      vi.advanceTimersByTime(2000)
      useWalk.getState().setGravity(true)
      vi.advanceTimersByTime(2000)
      expect(useWalk.getState().gravity).toBe(true)
      // Off again, then DOWN twice quickly through the button: gravity on.
      vi.advanceTimersByTime(DOUBLE_PRESS_MS + 1)
      press(down())
      expect(useWalk.getState().gravity).toBe(false)
      vi.advanceTimersByTime(DOUBLE_PRESS_MS + 1)
      press(down())
      vi.advanceTimersByTime(100)
      press(down())
      expect(useWalk.getState().gravity).toBe(true)
      // A quick descent's third tap lands on GRAVITY: ignored.
      vi.advanceTimersByTime(100)
      press(down())
      expect(useWalk.getState().gravity).toBe(true)
      // Later, a tap turns it off.
      vi.advanceTimersByTime(DOUBLE_PRESS_MS + 1)
      press(down())
      expect(useWalk.getState().gravity).toBe(false)
      // DOWN, JUMP, DOWN within the window: two steps and a jump, gravity stays off.
      vi.advanceTimersByTime(DOUBLE_PRESS_MS + 1)
      press(down())
      vi.advanceTimersByTime(50)
      press(find('touchpad__key--jump'))
      vi.advanceTimersByTime(50)
      press(down())
      expect(useWalk.getState().gravity).toBe(false)
      vi.advanceTimersByTime(2000)
      expect(useWalk.getState().gravity).toBe(false)
    } finally {
      vi.useRealTimers()
      resetDownPresses()
    }
  })
})

describe('JUMP and DOWN on the right (arkinox, 2026-11-10; owner, 2026-11-14, 2026-11-28 and 2026-12-03)', () => {
  /** The keys drawn inside the element with class `cls`. */
  const inside = (cls: string): string[] => {
    const box = find(cls)
    const out: string[] = []
    const walk = (n: ReactNode): void => {
      if (Array.isArray(n)) { n.forEach(walk); return }
      if (!isValidElement(n)) return
      const m = /touchpad__key--(\S+)/.exec((n as Btn).props.className ?? '')
      if (m) out.push(m[1])
      walk((n as Btn).props.children)
    }
    walk(box.props.children)
    return out
  }

  it('JUMP and DOWN are in the right cluster, and the walk pad holds no key', () => {
    useWalk.getState().enter()
    expect(inside('walkside')).toEqual(['jump', 'down'])
    expect(inside('touchpad')).toEqual([])
  })

  it('under GRAVITY too; no JUMP or DOWN while placing; no cluster outside WALK', () => {
    useWalk.getState().enter()
    useWalk.getState().setGravity(true)
    expect(inside('walkside')).toEqual(['jump', 'down'])
    useShards.setState({ pending: { type: 'message', text: 'hi' } })
    expect(cells()).not.toContain('jump')
    expect(drawn().some((b) => b.props.className === 'walkside')).toBe(false)
    useShards.getState().cancelDeploy()
    useWalk.getState().exit()
    expect(drawn().some((b) => b.props.className === 'walkside')).toBe(false)
  })

  it('the stick\'s zone is about a quarter of the screen tall, 220px on a phone held upright, the resting ring always inside it (owner, 2026-11-29: "the area that captures touch for the move joystick is too tall")', () => {
    const css = readFileSync(resolve(__dirname, '../../styles.css'), 'utf8')
    const at = css.indexOf('\n.walkstick {')
    const rule = css.slice(at, css.indexOf('}', at))
    const m = /height: clamp\((\d+)px, (\d+)vh, (\d+)px\);/.exec(rule)
    expect(m, 'the zone\'s height').not.toBeNull()
    const [lo, vh, hi] = [Number(m![1]), Number(m![2]), Number(m![3])]
    const height = (screen: number): number => Math.min(hi, Math.max(lo, (screen * vh) / 100))
    expect(rule).toContain('bottom: calc(var(--walkside-bottom) - 16px);')
    expect(rule).toContain('width: min(50vw, 340px, calc((100vw - var(--hud-shift-l) - var(--hud-shift-r)) / 2 - min(var(--hud-cover-l, 0px), 8px)));')
    // A 390x844 phone: about 220px tall (it was 360px), so its top edge is near 548px from the top, not 408px.
    const bottom = 92 - 16
    expect(height(844)).toBeGreaterThanOrEqual(200)
    expect(height(844)).toBeLessThanOrEqual(225)
    expect(844 - bottom - height(844)).toBeGreaterThan(540)
    expect(height(844) / 360).toBeLessThan(0.65)
    // At every screen height the resting ring's box (122px, from 92px up; 116px when lifted) lies inside the zone,
    // in WALK (the zone from 16px under it) and in TERRAIN (the zone from the box's own bottom).
    for (const screen of [375, 390, 500, 667, 812, 844, 932, 1024]) {
      for (const pad of [92, 116]) expect(pad - 16 + height(screen), `WALK at ${screen}px`).toBeGreaterThanOrEqual(pad + 122)
      expect(height(screen), `TERRAIN at ${screen}px`).toBeGreaterThanOrEqual(122)
    }
  })

  it('the stylesheet: the stick\'s place on the left over the menu button; on the right GRAVITY directly over the commit block, a clear gap, then round JUMP and DOWN on a thumb\'s arc, DOWN lower and outboard, and the LOOK ball above', () => {
    const css = readFileSync(resolve(__dirname, '../../styles.css'), 'utf8')
    const rule = (sel: string): string => {
      const at = css.indexOf(`\n${sel} {`)
      expect(at, sel).toBeGreaterThan(-1)
      return css.slice(at, css.indexOf('}', at))
    }
    const px = (name: string): number => Number(new RegExp(`${name}: (\\d+)px;`).exec(css)?.[1])
    // Owner, 2026-11-14: movement on the left, look and jump on the right.
    expect(rule('.touchpad--mode-walk')).toContain('left: var(--walkpad-left);')
    expect(rule('.touchpad--mode-walk')).toContain('right: auto;')
    // The box takes no touch: the stick's zone under it does.
    expect(rule('.touchpad--mode-walk')).toContain('pointer-events: none;')
    expect(css).toContain('--walkpad-left: var(--menu-left);')
    expect(rule('.app:has(.hosaka-pulse)')).toContain('--walkpad-left: calc(var(--menu-left) + var(--menu-size) + var(--routeov-gap));')
    expect(rule('.touchpad,\n.touchops')).toContain('right: var(--controls-right);')
    expect(css.indexOf('\n.touchpad--mode-walk {')).toBeGreaterThan(css.indexOf('\n.touchpad,\n.touchops {'))
    // The zone: under every button (the pad is 103, the LOOK ball 100), on the left only.
    expect(rule('.walkstick')).toContain('z-index: 99;')
    expect(rule('.walkstick')).toContain('touch-action: none;')
    // With the menu open on a wide screen (owner, 2026-11-29): 8px past the left panel, at most half the scene between
    // the panels; 0 and half the screen (at most 340px) with it closed, when every term is 0.
    expect(rule('.walkstick')).toContain('--stick-in: calc(var(--hud-cover-l, 0px) - var(--hud-shift-l) + min(var(--hud-cover-l, 0px), 8px));')
    expect(rule('.walkstick')).toContain('left: var(--stick-in);')
    expect(rule('.walkstick')).toContain('width: min(50vw, 340px, calc((100vw - var(--hud-shift-l) - var(--hud-shift-r)) / 2 - min(var(--hud-cover-l, 0px), 8px)));')
    expect(rule('.walkstick.is-terrain')).toContain('width: calc(var(--walkpad-left) + var(--walkside-width) + 2px - var(--stick-in));')
    // The right cluster: the controls' edge and width, lifted over the commit block.
    expect(rule('.walkside')).toContain('right: var(--controls-right);')
    expect(rule('.walkside')).not.toContain('left:')
    expect(rule('.walkside')).toContain('bottom: calc(var(--walkside-bottom) + var(--walkside-lift));')
    expect(rule('.walkside')).toContain('width: var(--walkside-width);')
    expect(css).toContain('--walkside-bottom: 92px;')
    expect(rule('.touchpad')).toContain('bottom: 92px;')
    // The commit block is 14 + 70 = 84px tall (one 70px row since LOCAL / LIVE moved into the chain chip, the old
    // 40 + 4 + 26, so nothing moved): GRAVITY directly over it, the block's own 4px gap
    // (owner, 2026-11-28: "The gravity button should go directly above the mode buttons and then have a gap
    // between it and the jump and down buttons"), JUMP and DOWN 24px or more over GRAVITY.
    expect(css).toContain('.touchops {\n  bottom: 14px;\n  display: grid;\n  grid-template-columns: 56px 62px;\n  /* One row since LOCAL / LIVE moved')
    expect(css).toContain('--walkside-lift: -4px;')
    expect(css).toContain('grid-template-rows: 70px;')
    expect(92 - 4 - (14 + 70)).toBe(4)
    expect(px('--arc-gap')).toBeGreaterThanOrEqual(24)
    // Round, larger than the old 38px keys, JUMP the larger and higher, inboard; DOWN lower and outboard.
    const last = (sel: string): string => { const at = css.lastIndexOf(`\n${sel} {`); return css.slice(at, css.indexOf('}', at)) }
    const jump = last('.walkside .touchpad__key--jump')
    const down = last('.walkside .touchpad__key--down')
    expect(rule('.walkside .touchpad__key--jump,\n.walkside .touchpad__key--down')).toContain('border-radius: 50%;')
    expect(jump).toContain('left: 0;')
    expect(jump).toContain('bottom: calc(var(--gravity-h) + var(--arc-gap) + var(--jump-rise));')
    expect(down).toContain('right: 0;')
    expect(down).toContain('bottom: calc(var(--gravity-h) + var(--arc-gap));')
    expect(px('--jump-size')).toBeGreaterThanOrEqual(60)
    expect(px('--down-size')).toBeGreaterThan(38)
    expect(px('--down-size')).toBeLessThanOrEqual(px('--jump-size'))
    expect(px('--jump-rise')).toBeGreaterThan(0)
    // The two circles do not touch: JUMP's centre (r, rise + r), DOWN's (W - d, d) in the 122px column.
    const j = px('--jump-size') / 2
    const d = px('--down-size') / 2
    const gap = Math.hypot((122 - d) - j, (px('--jump-rise') + j) - d) - j - d
    expect(gap).toBeGreaterThanOrEqual(6)
    // No GRAVITY chip under them any more (DOWN doubles as GRAVITY, owner 2026-12-03): its rules are gone, its
    // height kept, so JUMP and DOWN never moved.
    expect(css).not.toContain('.touchpad__key--gravity')
    // With a mouse in TERRAIN the hotbar's chip is the one gravity control: DOWN's GRAVITY face gives way, its place kept.
    expect(css).toContain('@media (hover: hover) and (pointer: fine) {\n  .app:has(.touchpad--terrain) .walkside .touchpad__key--down.is-gravity { visibility: hidden; pointer-events: none; }')
    expect(css).toContain('--walkside-h: calc(var(--gravity-h) + var(--arc-gap) + var(--jump-rise) + var(--jump-size));')
    // SPACE and C printed with a mouse only.
    expect(css).toContain('@media (hover: hover) and (pointer: fine) {\n  .walkside .touchpad__key--jump .touchpad__keyhint,')
    // The LOOK ball a gap above the cluster; beside it on a short screen.
    expect(rule('.orbsquare.walklook')).toContain('right: var(--controls-right);')
    expect(rule('.orbsquare.walklook')).toContain('bottom: calc(var(--walkside-bottom) + var(--walkside-lift) + var(--walkside-h) + var(--routeov-gap));')
    expect(css).toContain('@media (max-height: 520px) {\n  .orbsquare.walklook {\n    right: calc(var(--controls-right) + var(--walkside-width) + var(--routeov-gap));\n    bottom: max(calc(50% + 18px), calc(var(--walkside-bottom) + var(--walkside-lift)));')
    expect(css).not.toContain('.app:has(.hosaka-pulse) .walklook')
    expect(css).toContain('.app:has(.touchpad--mode-walk) .chatdock {\n    left: calc(var(--walkpad-left) + var(--controls-width) + var(--routeov-gap) + var(--hud-mid));')
    // Reduced motion: nothing of the stick fades.
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\n  \.walkstick__base,/)
  })
})

describe('HOP and VIEW keep their pad', () => {
  it('six directions, the two scale keys and the readout', () => {
    expect(cells()).toEqual(expect.arrayContaining(['away', 'up', 'toward', 'left', 'right', 'zoomout', 'down', 'zoomin']))
    expect(cells()).not.toContain('forward')
    expect(drawn().some((b) => b.props.className === 'touchpad__hub')).toBe(true)
  })

  it('EARTH from the compass is a full VIEW: every direction, the Region key in its cell, VIEW lit, and no pin key even with a pin down (arkinox, 2026-11-11)', () => {
    viewEarth()
    S().dropPin({ x: 1n, y: 2n, z: 3n }, 'OLD PIN')
    expect(cells()).toEqual(expect.arrayContaining(['region', 'earth', 'cube', 'away', 'up', 'toward', 'left', 'right']))
    expect(cells()).not.toContain('pin')
    expect(keys().some((b) => (b.props.className ?? '').includes('is-standdown'))).toBe(false)
    expect(find('is-view').props.children).toBe('VIEW')
    // BUILD from the view keeps it, but region mode is VIEW's: no Region key there.
    useBuilder.getState().enter('build')
    expect(cells()).not.toContain('region')
    useBuilder.getState().exit()
    S().clearFocus()
  })
})

describe('the commit slot on screen', () => {
  it('VIEW goes to BUILD, BUILD is lit white and goes to SCAN, lit purple, then HOP, and BUILD has RECALL off your avatar', () => {
    S().viewHere()
    press(find('is-view'))
    expect(currentPadMode()).toBe('build')

    expect(find('touchpad').props.className).toContain('touchpad--mode-build')
    expect(find('touchops').props.className).toContain('touchops--mode-build')
    const build = find('is-build')
    expect(build.props.className).toContain('is-on')
    expect(build.props.children).toBe('BUILD')
    S().moveCursor({ axis: 'x', dir: 1 })
    expect(find('touchops__cancel').props.children).toBe('RECALL')
    press(build)
    expect(currentPadMode()).toBe('scan')
    expect(find('touchpad').props.className).toContain('touchpad--mode-scan')
    expect(find('touchops').props.className).toContain('touchops--mode-scan')
    const scan = find('is-scan')
    expect(scan.props.className).toContain('is-on')
    expect(scan.props.children).toBe('SCAN')
    // SCAN is not VIEW: no Region key.
    expect(cells()).not.toContain('region')
    press(scan)
    expect(currentPadMode()).toBe('hop')
  })

  it('HOP is lit at rest, COMMIT takes its place with a move lined up, and HOP comes back lit', () => {
    const hop = find('is-hop')
    expect(hop.props.className).toContain('is-on')
    expect((hop.props as { 'aria-pressed'?: boolean })['aria-pressed']).toBe(true)
    S().moveCursor({ axis: 'x', dir: 1 })
    expect(drawn().some((b) => b.props.className?.split(' ').includes('is-hop'))).toBe(false)
    // The next action's own name: COMMIT, or a step of the way.
    expect(find('touchops__commit').props.disabled).toBe(false)
    S().cancel()
    expect(find('is-hop').props.className).toContain('is-on')
  })

  it('RECALL in BUILD brings the build cursor home and stays in BUILD; BUILD and WALK wait while a deploy is lined up, RECALL does not', () => {
    const home = { ...S().position }
    useBuilder.getState().enter('build')
    S().moveCursor({ axis: 'x', dir: 1 })
    useShards.setState({ pending: { type: 'message', text: 'hi' } })
    expect(find('is-build').props.disabled).toBe(true)
    press(find('is-build'))
    expect(useBuilder.getState().active).toBe(true)
    // RECALL never leaves BUILD now, so a lined-up deploy does not hold it.
    expect(find('touchops__cancel').props.disabled).toBeFalsy()
    press(find('touchops__cancel'))
    expect(useBuilder.getState().active).toBe(true)
    expect(S().cursor).toEqual(home)
    expect(useShards.getState().pending).not.toBeNull()
    // On your avatar the slot is WALK, held by the deploy: no walk, the deploy kept.
    const walk = find('touchops__walk')
    expect(walk.props.disabled).toBe(true)
    expect(walk.props.title).toBe('Place or cancel what is lined up first')
    press(walk)
    expect(S().walking).toBe(false)
    expect(currentPadMode()).toBe('build')
    expect(useShards.getState().pending).not.toBeNull()
    useShards.getState().cancelDeploy()
    useBuilder.getState().enter('build')
    expect(find('touchops__walk').props.disabled).toBe(false)
  })
})

/** WALK, a toggle in RECALL's slot (arkinox, 2026-11-12; store/padMode.ts). */
describe('the WALK toggle', () => {
  const cls = (b: Btn): string[] => (b.props.className ?? '').split(' ')
  const has = (c: string): boolean => drawn().some((b) => cls(b).includes(c))
  const pressed = (b: Btn): boolean | undefined => (b.props as { 'aria-pressed'?: boolean })['aria-pressed']

  it('is there in HOP at rest, dim and with no icon, beside HOP lit, and enters WALK', () => {
    const walk = find('touchops__walk')
    expect(cls(walk)).toEqual(expect.arrayContaining(['touchops__cancel', 'is-dim']))
    expect(cls(walk)).not.toContain('is-on')
    expect(walk.props.children).toBe('WALK')
    expect(pressed(walk)).toBe(false)
    expect(walk.props.title).toBe('Walk: first person, every press a step')
    expect((walk.props as { 'aria-label'?: string })['aria-label']).toBe('Walk: first person, every press a step')
    expect(cls(find('is-hop'))).toContain('is-on')
    press(walk)
    expect(currentPadMode()).toBe('walk')
  })

  it('in WALK is lit beside HOP dim, keyed the same so both ease; either goes back to HOP lit', () => {
    const before = { walk: find('touchops__walk').key, hop: find('is-hop').key }
    press(find('touchops__walk'))
    const walk = find('touchops__walk')
    expect(cls(walk)).toContain('is-on')
    expect(cls(walk)).not.toContain('is-dim')
    expect(pressed(walk)).toBe(true)
    const hop = find('is-hop')
    expect(cls(hop)).not.toContain('is-on')
    expect(pressed(hop)).toBe(false)
    expect(hop.props.title).toBe('Leave WALK and go back to HOP')
    // The same elements, dim to lit and lit to dim: the 400 ms ease runs on them.
    expect(walk.key).toBe(before.walk)
    expect(hop.key).toBe(before.hop)
    expect(has('is-walk')).toBe(false)

    press(hop)
    expect(currentPadMode()).toBe('hop')
    expect(cls(find('is-hop'))).toContain('is-on')
    expect(cls(find('touchops__walk'))).toContain('is-dim')

    press(find('touchops__walk'))
    press(find('touchops__walk'))
    expect(currentPadMode()).toBe('hop')
  })

  it('is RECALL in HOP with the cursor off your avatar, a move planned, or a job running', () => {
    S().moveCursor({ axis: 'x', dir: 1 })
    expect(has('touchops__walk')).toBe(false)
    expect(find('touchops__cancel').props.children).toBe('RECALL')
    S().cancel()
    expect(find('touchops__walk')).toBeTruthy()
    useCyberspace.setState({ plan: { status: 'paused' } as never })
    expect(has('touchops__walk')).toBe(false)
    useCyberspace.setState({ plan: null })
    // A proof computing or a cloud job: STOP or RECALL, never WALK.
    useCyberspace.setState({ proof: { ...S().proof, status: 'computing' } })
    expect(find('touchops__cancel').props.children).toBe('STOP')
    useCyberspace.setState({ proof: { ...S().proof, status: 'idle' }, cloud: { ...S().cloud, status: 'error' } })
    expect(find('touchops__cancel').props.children).toBe('RECALL')
    useCyberspace.setState({ cloud: { ...S().cloud, status: 'idle' } })
    expect(find('touchops__walk')).toBeTruthy()
  })

  it('in VIEW is WALK on your avatar and RECALL off it; RECALL comes home and stays in VIEW', () => {
    const home = { ...S().position }
    S().viewHere()
    expect(cls(find('is-view'))).toContain('is-on')
    expect(cls(find('touchops__walk'))).toContain('is-dim')
    S().moveCursor({ axis: 'x', dir: 1 })
    S().moveCursor({ axis: 'y', dir: 1 })
    expect(has('touchops__walk')).toBe(false)
    const recall = find('touchops__cancel')
    expect(recall.props.children).toBe('RECALL')
    expect(recall.props.title).toBe('Recall the cursor and the view to your avatar, still in VIEW (X)')
    press(recall)
    expect(currentPadMode()).toBe('view')
    expect(S().viewing()).toBe(true)
    expect(S().cursor).toEqual(home)
    expect(S().focus?.position).toEqual(home)
    expect(cls(find('touchops__walk'))).toContain('is-dim')
  })

  it('in VIEW is RECALL while a fly is under way or not yet landed, the cursor still home (review of #683)', () => {
    S().viewHere()
    expect(has('touchops__walk')).toBe(true)
    useViewFly.setState({ flown: true })
    expect(has('touchops__walk')).toBe(false)
    expect(find('touchops__cancel').props.children).toBe('RECALL')
    useViewFly.setState({ flown: false, pad: 1 })
    expect(has('touchops__walk')).toBe(false)
    useViewFly.setState({ pad: 0 })
    expect(has('touchops__walk')).toBe(true)
  })

  it('entered from VIEW keeps VIEW, dim, and goes back to VIEW at your avatar', () => {
    const home = { ...S().position }
    S().viewHere()
    press(find('touchops__walk'))
    expect(currentPadMode()).toBe('walk')
    expect(S().atHead()).toBe(true)
    const view = find('is-view')
    expect(cls(view)).not.toContain('is-on')
    expect(view.props.title).toBe('Leave WALK and go back to VIEW')
    expect(has('is-hop')).toBe(false)
    press(view)
    expect(currentPadMode()).toBe('view')
    expect(S().cursor).toEqual(home)
    // And by the lit WALK.
    press(find('touchops__walk'))
    press(find('touchops__walk'))
    expect(currentPadMode()).toBe('view')
  })

  it('entered from BUILD keeps BUILD, dim, and goes back to BUILD at your avatar', () => {
    const home = { ...S().position }
    useBuilder.getState().enter('build')
    expect(cls(find('touchops__walk'))).toContain('is-dim')
    press(find('touchops__walk'))
    expect(currentPadMode()).toBe('walk')
    expect(useBuilder.getState().active).toBe(false)
    const build = find('is-build')
    expect(cls(build)).not.toContain('is-on')
    expect(build.props.children).toBe('BUILD')
    expect(build.props.title).toBe('Leave WALK and go back to BUILD')
    press(find('touchops__walk'))
    expect(currentPadMode()).toBe('build')
    expect(S().cursor).toEqual(home)
    expect(cls(find('is-build'))).toContain('is-on')
  })

  // Must not regress (owner, 2026-11-11): steps ahead of their proofs make the slot STOP, which drops them back to the last proved step, still walking.
  it('in WALK with steps not yet proved, the slot is STOP and drops them back to the last proved step', () => {
    const start = { ...S().position }
    useWalk.getState().enter()
    useWalk.getState().press('up')
    useWalk.getState().press('right')
    expect(find('touchops__cancel').props.children).toBe('STOP')
    expect(has('touchops__walk')).toBe(false)
    press(find('touchops__cancel'))
    expect(S().walking).toBe(true)
    expect(useWalk.getState().queue).toEqual([])
    expect(useWalk.getState().open).toBeNull()
    expect(S().proof.status).not.toBe('computing')
    expect(S().position).toEqual(start)
    expect(S().cursor).toEqual(start)
    // All proved: the lit WALK is back in STOP's place.
    expect(cls(find('touchops__walk'))).toContain('is-on')
  })

  it('the stylesheet eases WALK and the mode button over 400 ms (not under reduced motion), and dims WALK in RECALL-in-WALK colors', () => {
    const css = readFileSync(resolve(__dirname, '../../styles.css'), 'utf8')
    const rule = /\.touchops__walk,\s*\.touchops__commit\.is-hop,\s*\.touchops__commit\.is-view,\s*\.touchops__commit\.is-build\s*\{\s*transition:([^}]*)\}/.exec(css)
    expect(rule).not.toBeNull()
    for (const prop of ['color', 'background-color', 'border-color']) expect(rule![1]).toMatch(new RegExp(`(^|,)\\s*${prop} 400ms`))
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.touchops__walk,[^}]*\{ transition: none; \}/)
    const dim = /\.touchops \.touchops__cancel\.touchops__walk\.is-dim \{([^}]*)\}/.exec(css)![1]
    expect(dim).toContain('color: var(--danger, #ff3b6b)')
    expect(dim).toContain('border-color: rgba(255, 59, 107, 0.4)')
    expect(dim).toContain('background-image: none')
    // HOP lit wears COMMIT's look.
    expect(css).toMatch(/\.touchops__commit\.is-armed,\s*\.touchops__commit\.is-hop\.is-on \{/)
  })
})

describe('the pad with the chain status strip up (it is a notice under the status row since 2026-12-03)', () => {
  it('never lifts the pad and never grows the commit block: the strip is not on the pad any more', () => {
    updateModes((m) => setModeOn(m, 'terrain', false))
    useCyberspace.setState({ held: true })
    for (const mode of ['hop', 'view', 'build', 'scan', 'hop'] as const) {
      expect(currentPadMode()).toBe(mode)
      expect(find('touchpad').props.className ?? '').not.toContain('is-lifted')
      expect(find('touchops').props.className).not.toContain('touchops--status')
      expect(drawn().some((b) => String(b.props.className ?? '').includes('chainstatus'))).toBe(false)
      press(find('touchops__commit'))
    }
    useCyberspace.setState({ held: false, chainConflict: null, canonicalLate: 0, live: false })
    updateModes((m) => setModeOn(m, 'terrain', true))
  })

  it('draws no commit block in BUILD while spectating, and so lifts nothing', async () => {
    useCyberspace.setState({ held: true })
    useBuilder.getState().enter('build')
    await spectate(getPublicKey(generateSecretKey()))
    expect(useBuilder.getState().active).toBe(true)
    expect(drawn().some((b) => b.props.className?.split(' ').includes('touchops'))).toBe(false)
    expect(find('touchpad').props.className ?? '').not.toContain('is-lifted')
    useCyberspace.setState({ held: false })
  })

  it('has no LOCAL / LIVE switch: it is in the chain chip (hud/LiveSwitch.tsx)', () => {
    expect(drawn().some((b) => String(b.props.className ?? '').includes('touchmode'))).toBe(false)
  })
})
