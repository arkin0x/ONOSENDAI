/**
 * throttleHeldKey.test.tsx: a tablet with a keyboard, W held (owner, 2026-12-28: "holding W on my tablet keyboard makes
 * the throttle ui disappear", and "while held (before it disappears) it flickers. It also flickers while walking").
 *
 * W went down and the page took it for "keys, not fingers" (hooks/useFingerInput.ts), so the throttle went, and the
 * thumb looking on the scene meanwhile brought it back at its next move: gone and back with every key repeat and every
 * move of the thumb, gone for good once the thumb lifted. On foot the stick's home swapped with the W A S D caps the
 * same way. A key is no pointer: only a mouse takes the page off fingers now.
 *
 * The page's own window listeners hear every event here, as on the tablet, and what is drawn is read after each one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Listener = (e: unknown) => void
const heard = vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>
  const heard = new Map<string, Set<(e: unknown) => void>>()
  g.window ??= globalThis
  g.innerWidth = 1280
  g.innerHeight = 800
  // Every listener the page puts on the window, by event type (capture or not: these are all heard first anyway).
  g.addEventListener = (t: string, f: (e: unknown) => void) => { if (!heard.has(t)) heard.set(t, new Set()); heard.get(t)!.add(f) }
  g.removeEventListener = (t: string, f: (e: unknown) => void) => { heard.get(t)?.delete(f) }
  // A tablet: its main pointer is a finger.
  g.matchMedia = (q: string) => ({ matches: /pointer:\s*coarse/.test(q), media: q, addEventListener: () => {}, removeEventListener: () => {} })
  return heard
})

import { ShipThrottle } from '../ShipThrottle'
import { WalkStickHome } from '../WalkStick'
import { useFingerInput } from '../../hooks/useFingerInput'
import { useShip } from '../../store/useShip'
import { SAILFIN } from '../../lib/ships/shipDef'
import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { walkKeyDown, walkKeyUp } from '../../hooks/useKeyboard'
import { holding, holdReleaseAll } from '../../store/walkHold'
import { useCyberspace } from '../../store/useCyberspace'

/** An event as the browser hands it to the window's listeners. */
const fire = async (type: string, more: Record<string, unknown> = {}): Promise<void> => {
  for (const f of [...(heard.get(type) ?? [])] as Listener[]) f({ type, ...more })
  await settled(1)
}
const keyW = (repeat: boolean): Promise<void> => fire('keydown', { code: 'KeyW', key: 'w', repeat })
const thumb = (type: 'pointerdown' | 'pointermove' | 'pointerup'): Promise<void> => fire(type, { pointerType: 'touch', pointerId: 3 })

const wears = (h: Host, cls: string): boolean => String(h.props.className ?? '').split(' ').includes(cls)
let open: Mounted | null = null

beforeEach(() => {
  ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 0
  ;(globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = () => {}
})
afterEach(async () => {
  await open?.unmount()
  open = null
  useShip.setState({ seated: null })
  holdReleaseAll()
})

/**
 * W held with the repeat on (a keydown with repeat:true every beat) for `beats`, the thumb looking meanwhile when
 * `look`; `drawn` read after every event. Returns how many reads found it gone and how often it changed.
 */
async function holdW(drawn: () => boolean, { beats = 30, repeat = true, look = false } = {}): Promise<{ gone: number; changes: number; reads: number }> {
  let gone = 0, changes = 0, reads = 0, last = drawn()
  const read = (): void => { const now = drawn(); reads++; if (!now) gone++; if (now !== last) changes++; last = now }
  if (look) { await thumb('pointerdown'); read() }
  await keyW(false); read()
  for (let i = 0; i < beats; i++) {
    if (repeat) { await keyW(true); read() }
    if (look) { await thumb('pointermove'); read() }
  }
  if (look) { await thumb('pointerup'); read() }
  await fire('keyup', { code: 'KeyW', key: 'w', repeat: false }); read()
  return { gone, changes, reads }
}

function Seat(): JSX.Element { return <ShipThrottle finger={useFingerInput()} terrain /> }
function OnFoot(): JSX.Element { return <WalkStickHome finger={useFingerInput()} held={false} terrain /> }
const throttle = (): boolean => !!open?.all().some((h) => wears(h, 'ship-throttle'))
const stick = (): boolean => !!open?.all().some((h) => wears(h, 'walkstick-home') && !wears(h, 'walkstick-home--keys'))

describe('W held on a tablet\'s keyboard', () => {

  it('seated: the throttle stays, with the repeat, without it, and with a thumb looking meanwhile', async () => {
    useShip.setState({ seated: SAILFIN })
    open = await mount(<Seat />)
    await thumb('pointerdown'); await thumb('pointerup')
    expect(throttle()).toBe(true)
    for (const how of [{ repeat: true }, { repeat: false }, { repeat: true, look: true }]) {
      const r = await holdW(throttle, how)
      expect({ how, ...r }).toEqual({ how, gone: 0, changes: 0, reads: r.reads })
      expect(throttle()).toBe(true)
    }
  })

  it('on foot: the stick\'s home stays the stick, never the W A S D caps', async () => {
    open = await mount(<OnFoot />)
    await thumb('pointerdown'); await thumb('pointerup')
    expect(stick()).toBe(true)
    for (const how of [{ repeat: true }, { repeat: false }, { repeat: true, look: true }]) {
      const r = await holdW(stick, how)
      expect({ how, ...r }).toEqual({ how, gone: 0, changes: 0, reads: r.reads })
    }
  })

  it('a mouse still takes the page off fingers, and a finger brings it back', async () => {
    useShip.setState({ seated: SAILFIN })
    open = await mount(<Seat />)
    await thumb('pointerdown')
    expect(throttle()).toBe(true)
    // A mouse MOVE right after a touch is a touch laptop's cursor jump, and keeps the fingers' controls
    // (hooks/useFingerInput.ts MOUSE_AFTER_TOUCH_MS; owner, 2027-01-01); a mouse press takes them off at once.
    await fire('pointermove', { pointerType: 'mouse', pointerId: 1 })
    expect(throttle()).toBe(true)
    await fire('pointerdown', { pointerType: 'mouse', pointerId: 1 })
    expect(throttle()).toBe(false)
    await thumb('pointerdown')
    expect(throttle()).toBe(true)
  })
})

describe('what W itself does, as before (hooks/useKeyboard.ts beside the window\'s listeners)', () => {
  const press = async (repeat: boolean): Promise<void> => {
    const e = { code: 'KeyW', key: 'w', repeat, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} }
    walkKeyDown(e)
    await fire('keydown', e)
  }
  const lift = async (): Promise<void> => { walkKeyUp('KeyW'); await fire('keyup', { code: 'KeyW', key: 'w', repeat: false }) }

  it('on foot: W walks from the press, its repeats add nothing, the key-up stops it, and the stick stays', async () => {
    useCyberspace.setState({ walking: true })
    open = await mount(<OnFoot />)
    await thumb('pointerdown'); await thumb('pointerup')
    await press(false)
    expect(holding()).toBe(true)
    expect(stick()).toBe(true)
    for (let i = 0; i < 10; i++) {
      await press(true)
      expect(holding()).toBe(true)
      expect(stick()).toBe(true)
    }
    await lift()
    expect(holding()).toBe(false)
    expect(stick()).toBe(true)
  })

  it('seated: W steps the throttle once, its repeats add nothing, the key-up keeps the step, and the throttle stays', async () => {
    useCyberspace.setState({ walking: true })
    useShip.setState({ seated: SAILFIN, step: 0 })
    open = await mount(<Seat />)
    await thumb('pointerdown'); await thumb('pointerup')
    await press(false)
    expect(useShip.getState().step).toBe(1)
    expect(throttle()).toBe(true)
    for (let i = 0; i < 10; i++) {
      await press(true)
      expect(useShip.getState().step).toBe(1)
      expect(throttle()).toBe(true)
    }
    await lift()
    expect(useShip.getState().step).toBe(1)
    expect(throttle()).toBe(true)
  })
})
