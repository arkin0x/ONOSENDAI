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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
// Mossweave's hold, stood in for: `moss.caught` says it has you, and letting go is counted.
const moss = vi.hoisted(() => ({ caught: false, let: 0 }))
vi.mock('../../store/mossCaught', async (orig) => ({
  ...(await orig() as object),
  mossLetGo: () => { if (!moss.caught) return false; moss.caught = false; moss.let++; return true },
}))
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

import { PadVines, padVinesClass, TouchControls, walkPad } from '../TouchControls'
import { setMossWallsForTest } from '../../lib/materials/mossWalls'
import { useMenuIsOpen } from '../../hooks/useMenuOpen'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useScan } from '../../store/useScan'
import { following } from '../../store/followView'
import { useTerrain } from '../../store/useTerrain'
import { useWalk } from '../../store/useWalk'
import { useShards } from '../../store/useShards'
import { walkKeyDown, walkKeysReleased } from '../../hooks/useKeyboard'
import { setFingerInput } from '../../hooks/useFingerInput'
import { viewEarth } from '../HyperspacePanel'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { spectate, stopSpectating } from '../../lib/spectator'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { useTutorialSwitch } from '../../tutorial/gate'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useTeachingList } from '../../store/modeOrder'
import { useViewFly } from '../../lib/viewFly'
import { currentPadMode, recall } from '../../store/padMode'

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
  it('DOWN wears GRAVITY and its key, Z, while gravity is on, and C as DOWN while it is off, with the tour on or off (owner, 2026-12-03: DOWN doubles as GRAVITY; C its key since 2026-12-15, F before)', () => {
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

  it('caught by Mossweave, the same button reads CAUGHT, lit as GRAVITY is, with Z as its key; never with gravity off (owner, 2026-12-25)', () => {
    const down = (gravity: boolean, caught: boolean) => walkPad(gravity, () => () => {}, true, caught).find((k) => k.cell === 'down')!
    expect([down(true, true).sub, down(true, true).tone, down(true, true).keyHint, down(true, true).single, down(true, true).label]).toEqual(['CAUGHT', 'gravity', 'Z', true, 'Mossweave has you. Tap to let go'])
    expect(down(true, false).sub).toBe('GRAVITY')
    expect(down(false, true).sub).toBe('DOWN')
  })

  it('DOWN carries Mossweave\'s vines in WALK with walls and ceilings on: grown and darker only while it has you (owner, 2026-12-25)', () => {
    const drawn = (b: { cell: string; caught?: boolean }, walking: boolean): string => renderToString(createElement(PadVines, { b, walking }))
    const grown = (html: string): boolean => /class="mossvines[^"]* is-on"/.test(html)
    try {
      setMossWallsForTest(true)
      expect(padVinesClass({ cell: 'down', caught: true }, true)).toBe(' has-vines is-caught')
      expect(padVinesClass({ cell: 'down' }, true)).toBe(' has-vines')
      expect([padVinesClass({ cell: 'down', caught: true }, false), padVinesClass({ cell: 'jump', caught: true }, true)]).toEqual(['', ''])
      const held = drawn({ cell: 'down', caught: true }, true), plain = drawn({ cell: 'down' }, true)
      expect([held.includes('mossvines--round'), grown(held), (held.match(/mossvines__leaf/g) ?? []).length > 5]).toEqual([true, true, true])
      expect([plain.includes('mossvines--round'), grown(plain)]).toEqual([true, false])
      expect([drawn({ cell: 'down', caught: true }, false), drawn({ cell: 'jump', caught: true }, true)]).toEqual(['', ''])
      setMossWallsForTest(false)
      expect([padVinesClass({ cell: 'down', caught: true }, true), drawn({ cell: 'down', caught: true }, true)]).toEqual(['', ''])
    } finally { setMossWallsForTest(false) }
  })

  it('caught by Mossweave, Z lets go and gravity stays on; the next Z is gravity\'s own switch (owner, 2026-12-25)', () => {
    useWalk.getState().enter()
    // Set in place: over nothing at all, gravity switched on by its own switch goes off again by itself.
    useWalk.setState({ gravity: true })
    moss.caught = true
    moss.let = 0
    try {
      keyDown('KeyZ')
      expect([moss.let, moss.caught, useWalk.getState().gravity]).toEqual([1, false, true])
      keyDown('KeyZ')
      expect([moss.let, useWalk.getState().gravity]).toEqual([1, false])
    } finally {
      moss.caught = false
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

  // Each key from a fresh WALK at the same head, against its keyboard key. Past the tour F is SMASH and R nothing
  // (owner, 2026-12-15), so JUMP is Space's and DOWN is C's.
  const pairs: Array<[string, string]> = [
    ['touchpad__key--jump', 'Space'],
    ['touchpad__key--down', 'KeyC'],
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
      // C and DOWN are one DOWN (store/downGravity.ts): a fresh press, not the second of a double press.
      resetDownPresses()
      press(find(cls))
      expect(S().cursor).toEqual(byKey)
      useWalk.getState().exit()
    })
  }

  // GO (owner, 2026-12-11: "R and F should do screen-UP and screen-DOWN just like Space and C (respectively) in both
  // modes, Go and View"): with the camera tipped, C (down since 2026-12-15, as F was), goes the way JUMP's
  // opposite goes, gravity off, as Space does up.
  it('with the camera tipped back, Space and C step where JUMP and DOWN do, not along the camera\'s up', () => {
    const level = S().axes()
    // The camera looking up past 45 degrees: the screen's up is what was the out axis, its out what was down.
    const tipped = { right: level.right, up: level.out, out: { axis: level.up.axis, dir: level.up.dir === 1 ? -1 : 1 } as const }
    for (const [code, cls] of [['Space', 'touchpad__key--jump'], ['KeyC', 'touchpad__key--down']] as const) {
      const home = { ...S().position }
      resetDownPresses()
      useWalk.getState().enter()
      useCyberspace.setState({ screenAxes: tipped })
      keyDown(code)
      const byKey = { ...S().cursor }
      useWalk.getState().exit()
      resetDownPresses()
      useWalk.getState().enter()
      useCyberspace.setState({ screenAxes: tipped })
      press(find(cls))
      const byPad = { ...S().cursor }
      useWalk.getState().exit()
      useCyberspace.setState({ screenAxes: null })
      expect(byKey, code).not.toEqual(home)
      expect(byKey, `${code} as ${cls}`).toEqual(byPad)
      // Not along the tipped camera's up, where F went before.
      const moved = (['x', 'y', 'z'] as const).find((k) => byKey[k] !== home[k])
      expect(moved, code).not.toBe(tipped.up.axis)
    }
  })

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
    expect(down().props.title).toBe('Gravity is on. Tap to turn it off (Z, or C twice)')
    expect(find('touchpad__key--jump').props.title).toBe('Jump (Space). Press again in the air to double jump.')
    press(down())
    expect(useWalk.getState().gravity).toBe(false)
    expect(sub()).toBe('DOWN')
    expect(String(down().props.className)).not.toContain('is-gravity')
    expect(down().props.title).toBe('Down one cell (C). Double press to turn gravity on (Z, or C twice)')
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

  it('on the teaching list the hint names Z alone: the keyboard\'s C twice switches gravity past the tour only (review of #1263)', () => {
    const noop = () => () => {}
    const title = (gravity: boolean, fTwice: boolean): unknown => walkPad(gravity, noop, fTwice).find((b) => b.cell === 'down')!.title
    expect(title(true, false)).toBe('Gravity is on. Tap to turn it off (Z)')
    expect(title(false, false)).toBe('Down one cell (C). Double press to turn gravity on (Z)')
    expect(title(true, true)).toBe('Gravity is on. Tap to turn it off (Z, or C twice)')
    expect(title(false, true)).toBe('Down one cell (C). Double press to turn gravity on (Z, or C twice)')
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
    // --air-raise: MAIN lifts them clear of the ghost block's distance where it must, 0 elsewhere (airStripLayout.test.ts).
    expect(rule('.walkside')).toContain('bottom: calc(var(--walkside-bottom) + var(--walkside-lift) + var(--air-raise, 0px));')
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
    // A desktop with a touch screen as well (MAIN's dock .terraindock--touch) keeps the face, as any touch screen, and draws no chip.
    expect(css).toContain('@media (hover: hover) and (pointer: fine) {\n  .app:has(.touchpad--terrain):not(:has(.terrainview .terraindock--touch)) .walkside .touchpad__key--down.is-gravity { visibility: hidden; pointer-events: none; }')
    expect(css).toContain('  .app:has(.terrainview .terraindock--touch) .terrain-gravity { display: none; }')
    expect(css).toContain('--walkside-h: calc(var(--gravity-h) + var(--arc-gap) + var(--jump-rise) + var(--jump-size));')
    // SPACE and C printed with a mouse only.
    expect(css).toContain('@media (hover: hover) and (pointer: fine) {\n  .walkside .touchpad__key--jump .touchpad__keyhint,')
    // The LOOK ball a gap above the cluster; beside it on a short screen.
    expect(rule('.orbsquare.walklook')).toContain('right: var(--controls-right);')
    expect(rule('.orbsquare.walklook')).toContain('bottom: calc(var(--walkside-bottom) + var(--walkside-lift) + var(--air-raise, 0px) + var(--walkside-h) + var(--routeov-gap));')
    expect(css).toContain('@media (max-height: 520px) {\n  .orbsquare.walklook {\n    right: calc(var(--controls-right) + var(--walkside-width) + var(--routeov-gap));\n    bottom: max(calc(50% + 18px), calc(var(--walkside-bottom) + var(--walkside-lift) + var(--air-raise, 0px)));')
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
    // The cursor on EARTH, off your avatar: RECALL stands in VIEW's slot (owner, 2026-12-07, item 20).
    expect(find('touchops__recall')).toBeDefined()
    // BUILD from the view keeps it, but region mode is VIEW's: no Region key there.
    useBuilder.getState().enter('build')
    expect(cells()).not.toContain('region')
    useBuilder.getState().exit()
    // RECALL: behind you, at the controls (owner, 2026-12-21).
    recall()
    expect(following()).toBe(true)
    void useTerrain.getState().exit()
    S().clearFocus()
  })
})


/** WALK, a toggle in RECALL's slot (arkinox, 2026-11-12; store/padMode.ts). */
describe('the WALK toggle', () => {
  // Its presses (in and out of WALK beside HOP, RECALL in its place, STOP with steps ahead of their proofs) were tests here
  // until only MAIN and VIEW stood (owner, 2026-12-03): WALK is MAIN's walking, and MAIN's STOP is the bottom row's
  // (terrain/TerrainDock.tsx; terrain/__tests__/terrainDock.test.ts).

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

  it('draws no commit block in BUILD while spectating, and so lifts nothing', async () => {
    // BUILD as a mode is the teaching list's (the newcomer view, the tour): past the tour a session is VIEW's PLACE HERE.
    useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true })
    try {
      useCyberspace.setState({ held: true })
      useBuilder.getState().enter('build')
      await spectate(getPublicKey(generateSecretKey()))
      expect(useBuilder.getState().active).toBe(true)
      expect(drawn().some((b) => b.props.className?.split(' ').includes('touchops'))).toBe(false)
      expect(find('touchpad').props.className ?? '').not.toContain('is-lifted')
    } finally {
      useCyberspace.setState({ held: false })
      useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false })
    }
  })
})

/**
 * The teaching list (the newcomer view, the tour, /demo, TV) keeps the commit slot's old ways: rewritten from the
 * tests the default pad had before MAIN and VIEW (review of #1093), with the newcomer view on so the list applies.
 */
describe('the teaching list keeps the commit slot\'s ways', () => {
  const cls = (b: Btn): string[] => (b.props.className ?? '').split(' ')
  const has = (c: string): boolean => drawn().some((b) => cls(b).includes(c))
  // The slot's words without its key hint (X): the first text it draws.
  const words = (b: Btn): string => {
    const first = (n: unknown): string => typeof n === 'string' ? n : Array.isArray(n) ? first(n[0]) : n && typeof n === 'object' && 'props' in n ? first((n as { props: { children?: unknown } }).props.children) : ''
    return first(b.props.children)
  }
  beforeEach(() => { useNewcomer.setState({ record: { stage: 'newcomer', choice: 'newcomer', seen: [] } as never }); useTeachingList.setState({ on: true }) })
  afterEach(() => { useNewcomer.setState({ record: { seen: [] } }); useTeachingList.setState({ on: false }); useViewFly.setState({ flown: false, pad: 0 }) })

  it('in VIEW, RECALL stands in WALK\'s place while a fly is under way or not yet landed, the cursor still home (review of #683)', () => {
    S().viewHere()
    expect(has('touchops__walk')).toBe(true)
    useViewFly.setState({ flown: true })
    expect(has('touchops__walk')).toBe(false)
    // RECALL for a newcomer too (2026-12-22): no button changes its name as the tutorial ends.
    const all = (n: unknown): string => typeof n === 'string' ? n : Array.isArray(n) ? n.map(all).join(' ') : n && typeof n === 'object' && 'props' in n ? all((n as { props: { children?: unknown } }).props.children) : ''
    expect(all(find('touchops__cancel').props.children)).toContain('RECALL')
    useViewFly.setState({ flown: false, pad: 1 })
    expect(has('touchops__walk')).toBe(false)
    useViewFly.setState({ pad: 0 })
    expect(has('touchops__walk')).toBe(true)
  })

  it('in WALK with steps not yet proved, the slot is STOP and drops them back to the last proved step (owner, 2026-11-11)', () => {
    const start = { ...S().position }
    useWalk.getState().enter()
    useWalk.getState().press('up')
    useWalk.getState().press('right')
    expect(words(find('touchops__cancel'))).toBe('STOP')
    expect(has('touchops__walk')).toBe(false)
    press(find('touchops__cancel'))
    expect(S().walking).toBe(true)
    expect(useWalk.getState().queue).toEqual([])
    expect(useWalk.getState().open).toBeNull()
    expect(S().proof.status).not.toBe('computing')
    expect(S().position).toEqual(start)
    expect(S().cursor).toEqual(start)
    expect(cls(find('touchops__walk'))).toContain('is-on')
  })

  it('RECALL in BUILD brings the build cursor home and stays in BUILD; BUILD and WALK wait while a deploy is lined up, RECALL does not', () => {
    const home = { ...S().position }
    useBuilder.getState().enter('build')
    S().moveCursor({ axis: 'x', dir: 1 })
    useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
    expect(find('is-build').props.disabled).toBe(true)
    press(find('is-build'))
    expect(useBuilder.getState().active).toBe(true)
    expect(find('touchops__cancel').props.disabled).toBeFalsy()
    press(find('touchops__cancel'))
    expect(useBuilder.getState().active).toBe(true)
    expect(S().cursor).toEqual(home)
    expect(useShards.getState().pending).not.toBeNull()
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
