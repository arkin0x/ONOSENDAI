/**
 * followView.test.ts - VIEW's two faces (owner, 2026-12-21): behind you, with GO going on underneath, and free. Every way
 * in and out, that what you were moving has stopped when the camera leaves you, and that none of it moves you or sends
 * anything.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)) },
    removeItem: (k: string) => { m.delete(k) }, clear: () => m.clear(), key: () => null, length: 0,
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
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))

import { publishMany } from '../../lib/relay'
import { postProof } from '../../lib/workers'
import { placeSpawn } from '../fixtures/placeSpawn'
import { useCyberspace } from '../useCyberspace'
import { useTerrain } from '../useTerrain'
import { useWalk } from '../useWalk'
import { useScan } from '../useScan'
import { useShards } from '../useShards'
import { useBuilder } from '../useBuilder'
import { useDemo } from '../useDemo'
import { useRegion } from '../useRegion'
import { useTutorial } from '../useTutorial'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { currentPadMode, enterTerrainMode, recall } from '../padMode'
import { resetModes } from '../modeOrder'
import { rideScreenNow } from '../rideScreen'
import { letGo, letGoLanded, lineUpHop, openFreeView, openViewAt, pressView, pressViewInGo, toggleScanVisor, viewKey, viewSlotRecalls } from '../viewToggle'
import { aloft, followZoom, following, steerNow, toolsRest, useFollowView, zoomFollow } from '../followView'
import { followLook } from '../../lib/followLook'
import { useToast } from '../useToast'
import { applyArrivalMode } from '../arrivalMode'
import { heldLevel, holdReleaseAll, holdStart, holding, stickHold } from '../walkHold'
import { walkInputOpen } from '../walkInput'
import { FOLLOW_STICK, FOLLOW_ZOOM_MAX } from '../../lib/followSettings'
import { walkFacing } from '../../lib/walkEye'
import { takeWalkLookRad } from '../../lib/walkLook'
import { StickTracker } from '../../lib/walkStick'
import { walkKeyDown } from '../../hooks/useKeyboard'
import { useFluidWalk } from '../fluidSwitch'
import { resetFluid, tickFluid } from '../walkFluid'

const S = () => useCyberspace.getState()
const chain = () => ({ events: S().events.length, position: { ...S().position }, cursor: { ...S().cursor } })
const far = () => ({ ...S().position, x: S().position.x + 5000n })

beforeEach(async () => {
  useTerrain.setState({ active: false })
  useBuilder.getState().exit()
  useScan.getState().exit()
  useRegion.getState().exit()
  useWalk.getState().exit()
  S().clearFocus()
  useTutorial.setState({ active: false })
  useDemo.setState({ active: false })
  useNewcomer.setState({ record: { seen: [] } })
  await placeSpawn()
  S().cancel()
  resetModes()
  holdReleaseAll()
  followZoom.value = 1
  enterTerrainMode({ noFall: true })
  vi.mocked(postProof).mockClear()
  vi.mocked(publishMany).mockClear()
})
afterEach(() => { holdReleaseAll(); useFollowView.setState({ on: false, outside: false, away: false }); FOLLOW_STICK.turns = false; useWalk.setState({ riding: false, falling: false, rideHops: 0 }) })

describe('in', () => {
  it('VIEW from GO is behind you: GO goes on, at the controls, and nothing is moved or sent', () => {
    const before = chain()
    pressView()
    expect(following()).toBe(true)
    expect(currentPadMode()).toBe('terrain')
    expect(S().walking && S().atHead() && walkInputOpen()).toBe(true)
    expect(S().viewing()).toBe(false)
    expect(chain()).toEqual(before)
    expect(postProof).not.toHaveBeenCalled()
    expect(publishMany).not.toHaveBeenCalled()
  })
  it('V does the same, mid-step too, and what is held walks on', () => {
    holdStart('key:KeyW', { fwd: 1, strafe: 0, vert: 0 })
    useCyberspace.setState({ proof: { ...S().proof, status: 'computing' } })
    viewKey(() => { throw new Error('not the old way in') })
    expect(following()).toBe(true)
    expect(holding()).toBe(true)
    viewKey(() => false)
    expect(following()).toBe(false)
    expect(currentPadMode()).toBe('terrain')
    expect(holding()).toBe(true)
    useCyberspace.setState({ proof: { ...S().proof, status: 'idle' } })
  })
  it('?mode=view is behind you; ?mode=region is free, at your avatar', () => {
    expect(applyArrivalMode('view')).toBe(true)
    expect(following()).toBe(true)
    useFollowView.setState({ on: false })
    expect(applyArrivalMode('region')).toBe(true)
    expect(S().viewing()).toBe(true)
  })
  it('the tour and /demo still open VIEW free', () => {
    useDemo.setState({ active: true })
    pressView()
    expect(following()).toBe(false)
    expect(currentPadMode()).toBe('view')
  })
})

describe('letting go of you', () => {
  it('a drag: what was held has stopped, the zoom stays, VIEW is the one it always was, at your avatar', () => {
    pressView()
    holdStart('key:KeyW', { fwd: 1, strafe: 0, vert: 0 })
    const at = { ...S().cursor }
    expect(openFreeView()).toBe('view')
    expect(following()).toBe(false)
    expect(useFollowView.getState().on).toBe(false)
    expect(holding()).toBe(false)
    expect(S().walking).toBe(false)
    expect(S().viewing()).toBe(true)
    expect(S().cursor).toEqual(at)
    expect(S().scaleExp).toBe(0)
  })
  it('SCAN from behind you, and from first person, is SCAN in a free VIEW', () => {
    pressView()
    expect(toggleScanVisor()).toBe(true)
    expect(currentPadMode()).toBe('scan')
    expect(useFollowView.getState().on).toBe(false)
  })
  it('a place opens there, never behind you, with RECALL on the button', () => {
    for (const behind of [false, true]) {
      if (currentPadMode() !== 'terrain') enterTerrainMode({ noFall: true })
      if (behind) pressView()
      const p = far()
      openViewAt(p, S().plane, 'THERE')
      expect(following()).toBe(false)
      expect(S().focus?.position).toEqual(p)
      expect(S().cursor).toEqual(p)
      expect(viewSlotRecalls()).toBe(true)
    }
  })
  it('GOAL lines up its hop in a free VIEW', () => {
    pressView()
    expect(lineUpHop(far(), S().plane)).toBe(true)
    expect(following()).toBe(false)
  })
  it('anything that takes your head or GO away ends it', () => {
    pressView()
    S().viewAt(far(), S().plane, 'A LINK')
    expect(following()).toBe(false)
    expect(useFollowView.getState().on).toBe(false)
  })
  it('the wheel stays with you to the farthest, then says no', () => {
    pressView()
    let n = 0
    while (zoomFollow(1.15) && n++ < 100) expect(followZoom.value).toBeLessThanOrEqual(FOLLOW_ZOOM_MAX)
    expect(n).toBeGreaterThan(2)
    expect(n).toBeLessThan(20)
  })
})

describe('a stray gesture on a ride or in the air (review of #1396)', () => {
  for (const [what, up, down] of [
    ['a ride', { riding: true }, { riding: false }],
    ['the steps a ride lands in', { rideHops: 2 }, { rideHops: 0 }],
    ['a jump', { falling: true }, { falling: false }],
  ] as const) {
    it(`${what} goes on, GO with it; the drag still held as you land lets go`, () => {
      pressView()
      useWalk.setState(up)
      const before = chain()
      expect(aloft()).toBe(true)
      expect(letGo(null, true)).toBe(false)
      for (let i = 0; i < 5; i++) expect(letGoLanded(true)).toBe(false)
      expect(followLook.asked).toBe(true)
      expect(following()).toBe(true)
      expect(currentPadMode()).toBe('terrain')
      expect(useWalk.getState()).toMatchObject(up)
      expect(chain()).toEqual(before)
      useWalk.setState(down)
      expect(letGoLanded(true)).toBe(true)
      expect(currentPadMode()).toBe('view')
      expect(letGoLanded(true)).toBe(false)
      expect(followLook.asked).toBe(false)
    })
    it(`${what}: the finger lifted, it is forgotten, and you land behind you with your controls`, () => {
      pressView()
      useWalk.setState(up)
      letGo(null, true)
      followLook.yaw = 1
      expect(letGoLanded(true)).toBe(false)
      expect(letGoLanded(false)).toBe(false)
      expect(followLook).toEqual({ asked: false, yaw: 0, pitch: 0 })
      useWalk.setState(down)
      // Another finger down since: not the one that asked.
      for (let i = 0; i < 5; i++) expect(letGoLanded(true)).toBe(false)
      expect(following()).toBe(true)
      expect(currentPadMode()).toBe('terrain')
    })
    it(`${what}: an arrow, the wheel or two fingers do nothing, then or later`, () => {
      pressView()
      useWalk.setState(up)
      let then = 0
      expect(letGo(() => { then++ })).toBe(false)
      expect(followLook.asked).toBe(false)
      useWalk.setState(down)
      expect(letGoLanded(false)).toBe(false)
      expect(then).toBe(0)
      expect(following()).toBe(true)
    })
  }
  for (const heldOn of [false, true]) {
    it(`a drag on a ride, a look back along your chain, and back once landed: nothing lets go late (${heldOn ? 'the finger still down' : 'lifted'})`, () => {
      pressView()
      expect(following()).toBe(true)
      useWalk.setState({ riding: true })
      letGo(null, true)
      // The CHAIN chip stepped back: the index is what it sets.
      useCyberspace.setState({ exploreIndex: 0 })
      expect(S().atHead()).toBe(false)
      expect(following()).toBe(false)
      expect(letGoLanded(heldOn)).toBe(false)
      expect(followLook.asked).toBe(false)
      useWalk.setState({ riding: false })
      useCyberspace.setState({ exploreIndex: null })
      expect(following()).toBe(true)
      for (let i = 0; i < 5; i++) expect(letGoLanded(heldOn)).toBe(false)
      expect(following()).toBe(true)
      expect(currentPadMode()).toBe('terrain')
    })
  }
  it('VIEW pressed meanwhile is GO, and nothing lets go later', () => {
    pressView()
    useWalk.setState({ falling: true })
    letGo(null, true)
    followLook.yaw = 1
    pressView()
    expect(following()).toBe(false)
    expect(followLook).toEqual({ asked: false, yaw: 0, pitch: 0 })
    useWalk.setState({ falling: false })
    expect(letGoLanded(true)).toBe(false)
    expect(currentPadMode()).toBe('terrain')
  })
  it('on the ground it lets go at once', () => {
    pressView()
    expect(letGo()).toBe(true)
    expect(currentPadMode()).toBe('view')
  })
})

describe('the mode button and V with something lined up to place (a phone on its side keeps the button)', () => {
  it('neither changes the view, in GO or behind you; with nothing lined up both do', () => {
    const key = () => viewKey(() => false)
    for (const press of [pressViewInGo, key]) for (const behind of [false, true]) {
      useFollowView.setState({ on: behind })
      // Only read: set for real with no cards mounted it would start BUILD, where over MAIN nothing changes mode (store/mainPlace.ts).
      const lined = vi.spyOn(useShards, 'getState').mockReturnValue({ ...useShards.getState(), pending: {} as never })
      press()
      lined.mockRestore()
      expect(useFollowView.getState().on).toBe(behind)
      expect(currentPadMode()).toBe('terrain')
      press()
      expect(useFollowView.getState().on).toBe(!behind)
    }
  })
})

describe('the tools rest until the camera is home', () => {
  it('behind you, and after VIEW again for as long as the camera is drawn away from your eye', () => {
    expect(toolsRest()).toBe(false)
    pressView()
    expect(toolsRest()).toBe(true)
    useFollowView.setState({ away: true })
    pressView()
    expect(following()).toBe(false)
    expect(toolsRest()).toBe(true)
    useFollowView.setState({ away: false })
    expect(toolsRest()).toBe(false)
  })
})

describe('RECALL', () => {
  it('mid-ride goes back to the ride, moving nobody and never refused', () => {
    pressView(); openFreeView()
    useCyberspace.setState({ transit: {} as never })
    try {
      useToast.setState({ toast: null } as never)
      recall()
      expect(useToast.getState().toast).toBe(null)
      expect(useCyberspace.getState().viewing()).toBe(false)
      expect(rideScreenNow()).toBe('home')
      expect(useCyberspace.getState().transit).not.toBe(null)
      expect(following()).toBe(false)
    } finally { useCyberspace.setState({ transit: null }) }
  })

  it('is the button in any free VIEW and brings the camera back behind you, moving nobody and sending nothing', () => {
    pressView()
    openFreeView()
    expect(viewSlotRecalls()).toBe(true)
    const before = chain()
    recall()
    expect(following()).toBe(true)
    expect(useWalk.getState().falling).toBe(false)
    expect(chain()).toEqual(before)
    expect(postProof).not.toHaveBeenCalled()
    pressView()
    expect(following()).toBe(false)
    expect(currentPadMode()).toBe('terrain')
  })
  it('from a far place too, by V, the cursor home first, still in VIEW; then behind you; from SCAN with its visor off', () => {
    openViewAt(far(), S().plane, 'THERE')
    viewKey(() => false)
    expect(following()).toBe(false)
    expect(currentPadMode()).toBe('view')
    expect(S().cursor).toEqual(S().position)
    viewKey(() => false)
    expect(following()).toBe(true)
    expect(S().cursor).toEqual(S().position)
    toggleScanVisor()
    recall()
    expect(following()).toBe(true)
    expect(useScan.getState().active).toBe(false)
  })
  it('keeps to its old work while a region is picked', () => {
    openFreeView()
    useRegion.getState().enter()
    const grown = useRegion.getState().active
    expect(grown).toBe(true)
    viewSlotRecalls()
    expect(following()).toBe(false)
  })
})

describe('the stick', () => {
  it('sideways steps you from behind as it does in GO, and turns nobody; a still thumb goes on through VIEW', () => {
    stickHold({ fwd: 0.6, strafe: 0.8, mag: 1 }, { fwd: 1, strafe: 1 })
    const go = heldLevel()
    expect(go.strafe).toBeGreaterThan(0)
    pressView()
    expect(following()).toBe(true)
    expect(heldLevel()).toEqual(go)
    expect(steerNow()).toBe(0)
    pressView()
    expect(heldLevel()).toEqual(go)
  })
  it('or turns you from behind, the walk keeping its forward share, by its one setting', () => {
    FOLLOW_STICK.turns = true
    pressView()
    stickHold({ fwd: 0.6, strafe: 0.8, mag: 1 }, { fwd: 1, strafe: 1 })
    expect(heldLevel().strafe).toBe(0)
    expect(heldLevel().fwd).toBeGreaterThan(0)
    expect(steerNow()).toBeCloseTo(0.8)
    stickHold({ fwd: 0, strafe: -1, mag: 1 }, { fwd: 0, strafe: -1 })
    expect(steerNow()).toBe(-1)
    expect(holding()).toBe(false)
    stickHold({ fwd: 0, strafe: 0, mag: 0 }, null)
    expect(steerNow()).toBe(0)
  })
})

/**
 * Owner, 2026-12-23: "the movement pad in third person doesn't strafe left and right. It turns you left and right. It
 * should strafe you." One push of the pad, or one key, takes you the same way at the same speed in GO and in VIEW.
 */
describe('a push of the pad moves you the same in GO and behind you in VIEW', () => {
  const DEGREES = [0, 30, 45, 90, 135, 200, 315]
  /** Pushes from the pad's middle, in its pixels (down is +y), its reach 50. */
  const PUSHES: Array<[string, number, number]> = [
    ['left', -50, 0], ['right', 50, 0], ['forward and left', -36, -36], ['forward and right', 36, -36], ['back and left', -36, 36], ['back and right', 36, 36], ['a little left', -20, 0],
  ]
  let clock = 5_000_000

  function face(deg: number): void {
    const r = (deg * Math.PI) / 180
    walkFacing.forward = { x: Math.sin(r), y: 0, z: -Math.cos(r) }
    walkFacing.right = { x: Math.cos(r), y: 0, z: Math.sin(r) }
    walkFacing.valid = true
  }
  /** A second of `hold` from the spawn, looking `deg`, in GO or VIEW: how far it took you, in gibsons, forward and right of where you look. */
  async function gone(behind: boolean, deg: number, hold: () => void): Promise<{ fwd: number; right: number }> {
    holdReleaseAll()
    useWalk.getState().exit()
    await placeSpawn()
    S().cancel()
    enterTerrainMode({ noFall: true })
    useWalk.getState().setGravity(false)
    if (behind !== following()) pressView()
    expect(following()).toBe(behind)
    resetFluid()
    face(deg)
    const from = { ...S().cursor }
    const looked = JSON.stringify(walkFacing)
    hold()
    for (let t = 0; t < 1000; t += 20) { clock += 20; vi.advanceTimersByTime(20); tickFluid(clock) }
    // Nothing of it turned you.
    expect(steerNow()).toBe(0)
    expect(takeWalkLookRad(1)).toEqual([0, 0])
    expect(JSON.stringify(walkFacing)).toBe(looked)
    holdReleaseAll()
    const to = S().cursor
    const x = Number(to.x - from.x), z = Number(to.z - from.z)
    expect(to.y).toBe(from.y)
    const { forward: f, right: r } = walkFacing
    return { fwd: x * f.x + z * f.z, right: x * r.x + z * r.z }
  }
  const push = (dx: number, dy: number) => (): void => {
    const pad = new StickTracker(() => 50)
    pad.down(1, 100, 100)
    const s = pad.move(1, 100 + dx, 100 + dy)!
    stickHold(s.vec, s.dir)
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
  })
  afterEach(() => {
    holdReleaseAll()
    useWalk.getState().exit()
    useFluidWalk.setState({ on: true, paused: false })
    walkFacing.valid = false
    resetFluid()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  for (const fluid of [true, false]) {
    it.each(PUSHES)(`%s, ${fluid ? 'gliding' : 'a step at a time'}`, async (_what, dx, dy) => {
      useFluidWalk.setState({ on: fluid, paused: false })
      for (const deg of DEGREES) {
        const go = await gone(false, deg, push(dx, dy))
        const view = await gone(true, deg, push(dx, dy))
        expect(view, `looking ${deg}`).toEqual(go)
        // And that is sideways, the way the pad was pushed.
        expect(Math.sign(Math.round(view.right)), `looking ${deg}`).toBe(Math.sign(dx))
        if (dy !== 0) expect(Math.sign(Math.round(view.fwd)), `looking ${deg}`).toBe(Math.sign(-dy))
        // A step at a time goes along the nearest axis (lib/walkSlide.ts), so up to 45 degrees off the pure side.
        else expect(Math.abs(view.fwd), `looking ${deg}`).toBeLessThan(fluid ? 1.5 : Math.abs(view.right) + 0.01)
      }
    })
    it.each([['KeyA', -1], ['KeyD', 1]] as const)(`%s, ${fluid ? 'gliding' : 'a step at a time'}`, async (code, side) => {
      useFluidWalk.setState({ on: fluid, paused: false })
      const press = (): void => { walkKeyDown({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} }) }
      for (const deg of DEGREES) {
        const go = await gone(false, deg, press)
        const view = await gone(true, deg, press)
        expect(view, `looking ${deg}`).toEqual(go)
        expect(Math.sign(Math.round(view.right)), `looking ${deg}`).toBe(side)
      }
    })
  }
})
