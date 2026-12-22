/**
 * viewHopVisuals.test.tsx - HOP HERE as it looks in VIEW (owner, 2026-12-03, after testing live: "I should be able to
 * see my avatar in VIEW mode and not a 'YOU' hud pointer. when I hold space or the HOP button, I don't see the arrow
 * from my current position to the new position. my avatar position should LERP to the new position via hop like it
 * used to").
 *
 * With the real Avatar, Cursor and Travel in a real R3F root, in your own VIEW: your avatar is drawn and there is no
 * YOU marker (back past the field's reach); the dashed legs run from your avatar to the cursor, as at your head, and
 * from anywhere while HOP HERE is held; a hop that lands in VIEW glides there (the anchor stays the view's), and the
 * view's own anchor riding its cursor is no journey of yours.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../AvatarShape', async () => {
  const { createElement } = await import('react')
  return { AvatarShape: (props: { outline?: boolean }) => createElement('group', { name: props.outline ? 'proven-outline' : 'avatar-shape' }) }
})
vi.mock('../TapTarget', async (real) => ({ ...(await real<object>()), TapTarget: () => null }))
vi.mock('../WorldLabel', () => ({ WorldLabel: () => null }))
vi.mock('../../store/useAvatars', async (real) => ({ ...(await real<object>()), useAvatarShard: () => null }))

import { createElement } from 'react'
import { Line } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { Avatar } from '../Avatar'
import { Cursor, legToCube } from '../Cursor'
import { Travel } from '../Travel'
import { avatarDrawnInView } from '../avatarInView'
import { useTargets } from '../../hooks/useTargets'
import { travelOffset } from '../../lib/travel'
import { useCalibration } from '../../lib/calibration'
import { useCyberspace, VIEW_FOCUS_LABEL } from '../../store/useCyberspace'
import { useHopHold, resetHopHold } from '../../store/hopHold'
import { useScan } from '../../store/useScan'
import { commitAnchor, commitScale } from '../../lib/renderFrame'
import type { CyberTarget } from '../../lib/targets'
import type { Position, ViewAxes } from '../../lib/space'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as ViewAxes
const PK = 'd'.repeat(64)
const HEAD: Position = { x: 0x1000000n + 8n, y: 0x2000000n + 8n, z: 0x3000000n + 8n }
const AIM: Position = { ...HEAD, x: HEAD.x + 3n }

let r: R3fRoot
let before: ReturnType<typeof useCyberspace.getState>
let targets: CyberTarget[] = []

function Probe(): null { targets = useTargets(); return null }
const scene = () => createElement('group', null, createElement(Travel, { axes: AXES }), createElement(Probe), createElement(Cursor, { axes: AXES }), createElement(Avatar))
const avatar = () => r.state().scene.getObjectByName('avatar-shape')
/** The hop legs (hop, sidestep, HOSAKA, the red rest leg): every line but the cursor's cell and the landing ghost. */
const legs = (): Line[] => {
  const out: Line[] = []
  r.state().scene.traverse((o) => { if (o instanceof Line && o.name !== 'cursor-cell' && o.name !== 'landing-ghost') out.push(o) })
  return out
}
const you = () => targets.find((t) => t.id === 'you')

/** Your own VIEW, opened where you stand, with the cursor `aim`. */
function ownView(aim: Position, at: Position = HEAD): void {
  useCyberspace.setState({
    anchor: at, anchorPlane: 0, cursor: aim,
    focus: { position: { ...at }, plane: 0, label: VIEW_FOCUS_LABEL, drive: true, view: true },
  })
}

beforeEach(async () => {
  before = useCyberspace.getState()
  useCalibration.setState({ hopHeight: 20, sidestepHeight: 16 })
  useCyberspace.setState({
    identity: { ...before.identity, pubkey: PK },
    anchor: HEAD, position: HEAD, cursor: HEAD, scaleExp: 0, plane: 0, headPlane: 0, anchorPlane: 0,
    walking: false, focus: null, spectate: null, exploreIndex: null, transit: null, plan: null, pendingTarget: null,
  })
  useScan.setState({ active: false })
  resetHopHold()
  travelOffset.set(0, 0, 0)
  commitAnchor(HEAD)
  commitScale(0)
  r = await r3fRoot()
  await r.render(scene())
  await r.frame()
})

afterEach(async () => {
  await r?.unmount()
  resetHopHold()
  travelOffset.set(0, 0, 0)
  useCyberspace.setState({ identity: before.identity, anchor: before.anchor, position: before.position, cursor: before.cursor, focus: null })
})

async function rerender(): Promise<void> {
  await r.render(scene())
  await r.frame()
}

describe('your avatar in VIEW', () => {
  it('is drawn, and there is no YOU marker pointing at it', async () => {
    ownView(AIM)
    await rerender()
    expect(useCyberspace.getState().viewing()).toBe(true)
    expect(avatar()).toBeDefined()
    expect(you()).toBeUndefined()
  })

  it('past the field\'s reach it is not drawn, and the YOU marker is the way home again', async () => {
    const far: Position = { ...HEAD, x: HEAD.x + (1n << 40n) }
    ownView(far, far)
    await rerender()
    expect(avatarDrawnInView(useCyberspace.getState(), 1e6)).toBe(false)
    expect(avatar()).toBeUndefined()
    expect(you()).toBeDefined()
  })
})

describe('the hop legs in VIEW', () => {
  it('run from your avatar to the cursor, as at your head', async () => {
    ownView(AIM)
    await rerender()
    expect(legs().length).toBeGreaterThan(0)
  })

  it('with the cursor on your avatar, or SCAN\'s visor on, there are none', async () => {
    ownView(HEAD)
    await rerender()
    expect(legs()).toHaveLength(0)
    ownView(AIM)
    useScan.setState({ active: true })
    await rerender()
    expect(legs()).toHaveLength(0)
  })

  it('from a far VIEW, only while HOP HERE is held', async () => {
    const far: Position = { ...HEAD, x: HEAD.x + (1n << 40n) }
    ownView(far, far)
    await rerender()
    expect(legs()).toHaveLength(0)
    useHopHold.setState({ phase: 'holding' })
    await rerender()
    expect(legs().length).toBeGreaterThan(0)
  })
})

describe('the landing ghost (owner, 2026-12-22, of the ball in the cursor: "just bin it altogether in the cursor in View mode")', () => {
  const ghost = () => r.state().scene.getObjectByName('landing-ghost')
  const at = (dx: bigint): Position => ({ ...HEAD, x: HEAD.x + dx })

  /** The x the leg on show ends at. */
  const legEnd = () => { const p = legs().find((l) => l.visible)!.geometry.getAttribute('position'); return p.getX(p.count - 1) }

  it('is not in VIEW\'s cursor, and the line ends at its cube\'s edge', async () => {
    ownView(AIM)
    await rerender()
    expect(ghost()).toBeUndefined()
    expect(r.state().scene.getObjectByName('cursor-cell')).toBeDefined()
    expect(legEnd()).toBeCloseTo(2.5, 5)
  })

  it('the line comes into the cube through the face it meets first, from any side', () => {
    expect(legToCube([0, 0, 0], [4, 2, 0], [4, 2, 0])).toEqual([3.5, 1.75, 0])
    expect(legToCube([0, 0, 0], [0, -4, 0], [0, -4, 0])).toEqual([0, -3.5, 0])
    // From inside the cube, or ending short of it: as it is.
    expect(legToCube([0.2, 0, 0], [0, 0.3, 0], [0, 0, 0])).toEqual([0, 0.3, 0])
    expect(legToCube([0, 0, 0], [7, 0, 0], [12, 0, 0])).toEqual([7, 0, 0])
  })

  it('stands where the hop lands when that is short of the cursor', async () => {
    // HEAD is 8 into its 16: the wall is between +7 and +8, and a hop of height 4 lands at +7.
    useCalibration.setState({ hopHeight: 4 })
    ownView(at(13n))
    await rerender()
    expect(ghost()!.position.x).toBeCloseTo(7, 5)
    expect(legEnd()).toBeCloseTo(7, 5)
  })

  it('is gone when the hop lands elsewhere inside the cursor\'s cube', async () => {
    // Over the wall from +7 the sidestep lands at +8, the cursor at +12: one cell at this zoom.
    useCalibration.setState({ hopHeight: 4 })
    useCyberspace.setState({ position: at(7n), scaleExp: 3 })
    commitScale(3)
    ownView(at(12n))
    await rerender()
    expect(legs().some((l) => l.visible)).toBe(true)
    expect(ghost()).toBeUndefined()
  })

  it('at your head, outside VIEW, stands in the cursor as before', async () => {
    useCyberspace.setState({ cursor: AIM })
    await rerender()
    expect(ghost()!.position.x).toBeCloseTo(3, 5)
    expect(legEnd()).toBeCloseTo(3, 5)
  })
})

describe('HOP HERE lands in VIEW', () => {
  it('your avatar glides from where it stood to where it landed; the anchor stays the view\'s', async () => {
    ownView(AIM)
    await rerender()
    expect(travelOffset.length()).toBe(0)
    // The proof lands: the position moves, the anchor does not (applyProofMessage moves it only at your head).
    useCyberspace.setState({ position: AIM })
    await r.render(scene())
    expect(useCyberspace.getState().anchor).toEqual(HEAD)
    // Drawn back where it stood, three cells behind, and gliding forward from there.
    expect(travelOffset.x).toBeCloseTo(-3, 1)
    expect(avatar()).toBeDefined()
  })

  it('the view\'s anchor riding its cursor is no journey of yours: nothing glides', async () => {
    ownView(AIM)
    await rerender()
    const moved: Position = { ...HEAD, y: HEAD.y + 5n }
    useCyberspace.setState({ anchor: moved, focus: { ...useCyberspace.getState().focus!, position: moved } })
    await r.render(scene())
    expect(travelOffset.length()).toBe(0)
  })
})
