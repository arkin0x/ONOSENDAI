/**
 * wellTarget.test.tsx - TARGET for gravity wells, and a target always on screen (owner, 2026-12-27: "the well chip overlay
 * needs a TARGET command (placed and wild wells) so you can navigate there in a ship ... For wild wells the target moves;
 * it should follow the well"; "whatever you target must stay visible at every zoom level, no matter what"):
 * - a wild well's target follows it round its orbit, from the clock the scene draws it by, and a ship's pointer with it;
 * - a placed well's target is where it stands, in its own plane; one HUD target at a time;
 * - the marker is never lost: from the projector to the HUD, at every zoom and at any distance, ahead, beside or behind;
 * - TARGET on the chip's rows (placed and wild) and in the CODEX's details.
 * No network: every send is a stand-in, and nothing is published.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

const published = vi.hoisted(() => ({ n: 0 }))
/** The projector's frame, caught so a test runs it against a real camera. */
const sceneFrames = vi.hoisted(() => [] as Array<(state: unknown) => void>)
vi.mock('@react-three/fiber', () => ({ useFrame: (cb: (state: unknown) => void) => { sceneFrames.push(cb) }, useThree: () => undefined }))
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => { published.n++; return { ok: true } }),
  publish: vi.fn(async () => { published.n++; return { ok: true } }),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
/** The HUD the markers keep clear of (hooks/useCover): none, unless a test puts the compass there. */
const hudGuards = vi.hoisted(() => ({ list: [] as Array<{ box: { left: number; top: number; right: number; bottom: number } }> }))
vi.mock('../../hooks/useCover', () => ({ readCovers: () => [], readGuards: () => hudGuards.list, setCoverWatch: () => {} }))

import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { PerspectiveCamera, Vector3 } from 'three'
import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { AuroraChip } from '../AuroraChip'
import { Targets, reachFor } from '../Targets'
import { setStatusPanel } from '../statusPanels'
import { CodexWells } from '../../terrain/BagCodexWells'
import { TargetProjector, screenPoint } from '../../scene/TargetProjector'
import { wellTargetMarker } from '../../hooks/useTargets'
import { WELL_TARGET, chosenKind, targetScreens, type CyberTarget } from '../../lib/targets'
import { MAX_SCALE_EXP, type Position, type ViewAxes } from '../../lib/space'
import { targetWay } from '../../lib/ships/look/senses'
import { setHudTarget, setPlaceTarget, setWellTarget, useStarredChunks, type WellTarget } from '../../store/starredChunks'
import { useCyberspace } from '../../store/useCyberspace'
import { keepWellTarget, useGravityWells } from '../../store/useGravityWells'
import { wellHold } from '../../store/wellHold'
import { useProfiles } from '../../store/useProfiles'
import { useTutorial } from '../../store/useTutorial'
import { useWellPull } from '../../store/wellPull'
import { useWildWells } from '../../store/useWildWells'
import { checkWildHere, useWildHere, useWildWatch } from '../../store/wildWatch'
import { setWildClockForTest } from '../../store/wildClock'
import { setWildWellsSwitchForTest } from '../../lib/wildWells/switch'
import { TIERS, T0_MS, stateAt, wellOf, type WildWell } from '../../lib/wildWells/wildWells'
import { WILD_WATCH_PREFIX, wildCentreAt } from '../../lib/wildWells/watch'
import { placedCode, wildCode } from '../../lib/wildWells/wellCode'
import { placementKey, type Well } from '../../lib/gravityWell/wellRules'

const NOW = T0_MS + 555_000_000_000
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 5))
const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }

function firstWell(): WildWell {
  const n = BigInt(TIERS[0].n)
  for (let i = 0; i < 40000; i++) {
    const w = wellOf(0, (300_000n + BigInt(i)) << n, 77n << n, (400_000n + BigInt(i % 7)) << n, 0)
    if (w && !w.pair) return w
  }
  throw new Error('no well')
}
const well = firstWell()
const me = (): string => useCyberspace.getState().identity.pubkey
const ask = useProfiles.getState().request
const was = { cursor: useCyberspace.getState().cursor, plane: useCyberspace.getState().plane, anchor: useCyberspace.getState().anchor, scaleExp: useCyberspace.getState().scaleExp }

const wildTarget = (w: WildWell = well): WellTarget => ({ kind: 'wild', id: w.id, well: w })
const placed = (owner: string, id: string, at: Position, cores = 2): Well => ({ owner, id, at, plane: 0, cores, strength: '1', placed: 1, createdAt: 1, out: false })

let clock = NOW
beforeEach(() => {
  published.n = 0
  clock = NOW
  setWildWellsSwitchForTest(true)
  setWildClockForTest(() => clock)
  useProfiles.setState({ request: () => {} })
  useTutorial.setState({ active: false })
  useGravityWells.setState({ owners: [], off: new Set() })
  useWildWatch.setState({ owner: '', record: { v: 1, watched: {} } })
  useStarredChunks.setState({ guide: null, place: null, well: null })
  for (const k of Object.keys(targetScreens)) delete targetScreens[k]
  sceneFrames.length = 0
  localStorage.clear()
})
afterEach(() => {
  setStatusPanel('auroras', false)
  useWellPull.setState({ wells: new Set(), warned: new Set(), on: true })
  useWildWells.setState({ wells: [] })
  useWildHere.setState({ wells: [] })
  useGravityWells.setState({ owners: [], room: null })
  useStarredChunks.setState({ guide: null, place: null, well: null })
  useCyberspace.setState({ cursor: was.cursor, plane: was.plane, anchor: was.anchor, scaleExp: was.scaleExp })
  useProfiles.setState({ request: ask })
  setWildWellsSwitchForTest(null)
  setWildClockForTest(null)
})

/** A camera at render [0, 0, 0]'s side, looking along -z, as the rig leaves it. */
function cameraLooking(dir: Vector3 = new Vector3(0, 0, -1)): PerspectiveCamera {
  const c = new PerspectiveCamera(55, 390 / 844, 0.1, 6000)
  c.position.set(0, 0.6, 3)
  c.lookAt(c.position.clone().add(dir))
  c.updateMatrixWorld()
  c.updateProjectionMatrix()
  return c
}

/** Mounts the projector on `targets` and runs one of its frames with `camera`. */
async function project(targets: CyberTarget[], camera: PerspectiveCamera, size = { width: 390, height: 844 }): Promise<Mounted> {
  sceneFrames.length = 0
  const m = await mount(createElement(TargetProjector, { axes: AXES, targets }))
  for (const f of sceneFrames) f({ camera, size })
  return m
}
const runFrames = (camera: PerspectiveCamera): void => { for (const f of sceneFrames) f({ camera, size: { width: 390, height: 844 } }) }

const chebyshev = (a: Position, b: Position): bigint => {
  const g = (k: 'x' | 'y' | 'z'): bigint => (a[k] > b[k] ? a[k] - b[k] : b[k] - a[k])
  const [x, y, z] = [g('x'), g('y'), g('z')]
  return x > y ? (x > z ? x : z) : y > z ? y : z
}

describe('a wild well\'s target follows the well', () => {
  it('is where its core is now, from its orbit and the wild wells\' clock, a minute later somewhere else', () => {
    const t = wellTargetMarker(wildTarget(), well.plane, () => clock)!
    expect(t.id).toBe(WELL_TARGET)
    expect(chosenKind(t)).toBe('well')
    expect(t.label).toBe(`SMALL WILD WELL ${wildCode(well.id)}`)
    expect(t.track).toBeDefined()
    const first = t.track!()
    expect(first).toEqual(wildCentreAt(well, NOW))
    // Where the scene draws its core (scene/WildWells.tsx): the region's base plus member 0 of stateAt, at this clock.
    const p = new Float64Array(6), v = new Float64Array(6)
    stateAt(well, NOW, p, v)
    expect(first).toEqual({ x: well.bx + BigInt(Math.floor(p[0])), y: well.by + BigInt(Math.floor(p[1])), z: well.bz + BigInt(Math.floor(p[2])) })
    clock = NOW + 60_000
    const later = t.track!()
    expect(later).toEqual(wildCentreAt(well, NOW + 60_000))
    // A small well goes 2 to 6 gibsons a second: a minute on, it has moved.
    expect(chebyshev(first, later)).toBeGreaterThan(30n)
  })

  it('the projector and a ship\'s pointer follow it frame by frame, its distance as it is now', async () => {
    const here = wildCentreAt(well, NOW)
    const anchor = { x: here.x - 300n, y: here.y, z: here.z + 400n }
    useCyberspace.setState({ anchor, scaleExp: 0 })
    const t = wellTargetMarker(wildTarget(), well.plane, () => clock)!
    const camera = cameraLooking()
    const m = await project([t], camera)
    const s1 = targetScreens[WELL_TARGET]
    expect(s1.chosen).toBe('well')
    expect(s1.distance).toBe(chebyshev(anchor, wildCentreAt(well, NOW)))
    const way1 = targetWay({ [WELL_TARGET]: s1 }, new Map())
    expect(way1).not.toBeNull()
    // Two minutes on, the same target list: the marker has gone where the well has.
    clock = NOW + 120_000
    runFrames(camera)
    const s2 = targetScreens[WELL_TARGET]
    expect(s2.distance).toBe(chebyshev(anchor, wildCentreAt(well, NOW + 120_000)))
    expect(s2.distance).not.toBe(s1.distance)
    expect([s2.x, s2.y]).not.toEqual([s1.x, s1.y])
    const way2 = targetWay({ [WELL_TARGET]: s2 }, new Map())
    expect(way2).not.toBeNull()
    expect(way2!.turn).not.toBeCloseTo(way1!.turn, 3)
    await m.unmount()
  })

  it('a ship heads to the well first, before a player you track', async () => {
    const camera = cameraLooking()
    useCyberspace.setState({ anchor: { ...wildCentreAt(well, NOW), x: wildCentreAt(well, NOW).x + 5000n }, scaleExp: 0 })
    const near = 'e'.repeat(64)
    const m = await project([wellTargetMarker(wildTarget(), well.plane, () => clock)!, { id: near, label: 'P', color: '#fff', at: { ...wildCentreAt(well, NOW), x: wildCentreAt(well, NOW).x + 4990n, z: wildCentreAt(well, NOW).z - 9n } }], camera)
    expect(targetScreens[near].chosen).toBe('player')
    const way = targetWay(targetScreens, new Map())
    const wellOnly = targetWay({ [WELL_TARGET]: targetScreens[WELL_TARGET] }, new Map())
    expect(way).toEqual(wellOnly)
    await m.unmount()
  })

  it('by the wild wells\' own clock, as it is at each frame: a clock set after the marker was made is the one read', () => {
    const t = wellTargetMarker(wildTarget(), well.plane)!
    expect(t.track!()).toEqual(wildCentreAt(well, NOW))
    setWildClockForTest(() => NOW + 90_000)
    expect(t.track!()).toEqual(wildCentreAt(well, NOW + 90_000))
  })

  it('none in another plane, and none while wild wells are off', () => {
    expect(wellTargetMarker(wildTarget(), 1 - well.plane)).toBeNull()
    setWildWellsSwitchForTest(false)
    expect(wellTargetMarker(wildTarget(), well.plane)).toBeNull()
  })
})

describe('a placed well\'s target', () => {
  const at = { x: (1n << 70n) + 17n, y: 1n << 60n, z: 1n << 72n }
  const w = placed('b'.repeat(64), 'ab12'.padEnd(64, '0'), at)

  it('is where the well stands, named by its code, in its own plane only', () => {
    const t = wellTargetMarker({ kind: 'placed', id: placementKey(w), event: w.id, at: w.at, plane: 0 }, 0)!
    expect(t).toMatchObject({ id: WELL_TARGET, label: `WELL ${placedCode(w.id)}`, at })
    expect(t.track).toBeUndefined()
    expect(chosenKind(t)).toBe('well')
    expect(wellTargetMarker({ kind: 'placed', id: placementKey(w), event: w.id, at: w.at, plane: 0 }, 1)).toBeNull()
  })

  it('one HUD target: a well takes a place\'s or a chunk\'s off, and either takes the well\'s; again, off', () => {
    const tw: WellTarget = { kind: 'placed', id: placementKey(w), event: w.id, at, plane: 0 }
    setPlaceTarget('0:1,2,3', true)
    setWellTarget(tw, true)
    expect(useStarredChunks.getState()).toMatchObject({ well: tw, place: null })
    setPlaceTarget('0:1,2,3', true)
    expect(useStarredChunks.getState()).toMatchObject({ well: null, place: '0:1,2,3' })
    setWellTarget(tw, true)
    setHudTarget('chunk-key', true)
    expect(useStarredChunks.getState().well).toBeNull()
    expect(useStarredChunks.getState().guide?.hud).toBe(true)
    setWellTarget(tw, true)
    expect(useStarredChunks.getState().guide).toBeNull()
    // Another well moves it; off only for the well targeted.
    setWellTarget(wildTarget(), true)
    expect(useStarredChunks.getState().well?.id).toBe(well.id)
    setWellTarget(tw, false)
    expect(useStarredChunks.getState().well?.id).toBe(well.id)
    setWellTarget(wildTarget(), false)
    expect(useStarredChunks.getState().well).toBeNull()
  })

  describe('while it stands, and no longer', () => {
    const mine = placed('c'.repeat(64), 'ef56'.padEnd(64, '0'), at)
    const target = (): Extract<WellTarget, { kind: 'placed' }> => ({ kind: 'placed', id: placementKey(mine), event: mine.id, at, plane: 0 })
    afterEach(() => { wellHold.known = null; useGravityWells.setState({ owners: [] }) })
    const standing = (wells: Well[]): void => { useGravityWells.setState({ owners: [{ owner: mine.owner, wells }] }); keepWellTarget() }

    it('picked up (by hand, on the chip, or by its owner elsewhere): the target is let go once its room is read', () => {
      wellHold.known = () => true
      setWellTarget(target(), true)
      standing([mine])
      expect(useStarredChunks.getState().well).toEqual(target())
      standing([])
      expect(useStarredChunks.getState().well).toBeNull()
    })

    it('out of its room, or before the relays answer, it is kept as it was', () => {
      wellHold.known = () => false
      setWellTarget(target(), true)
      standing([])
      expect(useStarredChunks.getState().well).toEqual(target())
    })

    it('a change of strength keeps it, and its code follows the entry it stands as now; TARGET again turns it off', () => {
      wellHold.known = () => true
      setWellTarget(target(), true)
      const stronger = { ...mine, id: '9a0b'.padEnd(64, '1'), strength: '2' as const }
      standing([stronger])
      expect(useStarredChunks.getState().well).toMatchObject({ id: placementKey(mine), event: stronger.id })
      expect(wellTargetMarker(useStarredChunks.getState().well, 0)).toMatchObject({ label: `WELL ${placedCode(stronger.id)}`, at })
      setWellTarget({ ...target(), event: stronger.id }, false)
      expect(useStarredChunks.getState().well).toBeNull()
    })

    it('every way a well stops standing reaches the check: each read of the room and each change applied', () => {
      const src = readFileSync(new URL('../../store/useGravityWells.ts', import.meta.url), 'utf8')
      expect(src).toMatch(/bump\(\{ owners, capped \}\)\s*keepWellTarget\(\)/)
      expect(src).toMatch(/if \(r\.answered\) knownBase = r\.base\s*keepWellTarget\(\)/)
      // The terrain's PICK UP and the chip's both write through pickUpWell, whose write reads the room again.
      expect(readFileSync(new URL('../../store/useTerrain.ts', import.meta.url), 'utf8')).toMatch(/void pickUpWell\(well\.lookupId, well\.id\)/)
    })
  })
})

describe('a target always stays on screen', () => {
  // The HUD's markers' layer and its elements as stand-ins (no DOM), as hud/__tests__/targetsBehind.test.tsx has them.
  let W = 390, H = 844
  interface Fake { style: Record<string, string>; dataset: Record<string, string>; textContent?: string }
  const markers = new Map<string, Fake & { isConnected: boolean; querySelector: (sel: string) => Fake | null }>()
  let hudFrames: Array<(t: number) => void> = []
  const fake = (): Fake & { isConnected: boolean; querySelector: (sel: string) => Fake | null } => {
    const parts = new Map<string, Fake>()
    return { style: {}, dataset: {}, isConnected: true, querySelector: (sel) => { if (!parts.has(sel)) parts.set(sel, { style: {}, dataset: {} }); return parts.get(sel)! } }
  }
  async function hud(targets: CyberTarget[]): Promise<Mounted> {
    markers.clear()
    hudFrames = []
    ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = (f: (t: number) => void) => { hudFrames.push(f); return hudFrames.length }
    ;(globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = () => { hudFrames = [] }
    const m = await mount(createElement(Targets, { targets }))
    const layer = m.all().find((h: Host) => h.props.className === 'targets')!
    Object.assign(layer, {
      clientWidth: W, clientHeight: H,
      getBoundingClientRect: () => ({ left: 0, top: 0, right: W, bottom: H, width: W, height: H }),
      querySelector: (sel: string) => { const id = /data-target="([^"]+)"/.exec(sel)?.[1]; if (!id) return null; if (!markers.has(id)) markers.set(id, fake()); return markers.get(id)! },
    })
    return m
  }
  const hudFrame = (): void => { const next = hudFrames; hudFrames = []; for (const f of next) f(0) }
  const placeOf = (id: string): { x: number; y: number } | null => {
    const m = /translate\(([-\d.e+]+)px, ([-\d.e+]+)px\)/.exec(markers.get(id)?.style.transform ?? '')
    return m ? { x: Number(m[1]), y: Number(m[2]) } : null
  }

  it('at every zoom, at any distance, ahead, beside and behind: placed on the screen, never lost', async () => {
    const me: Position = { x: (1n << 83n) + 12345n, y: (1n << 83n) - 777n, z: (1n << 83n) + 3n }
    const ways: Array<[string, Vector3]> = [['ahead', new Vector3(0, 0, -1)], ['beside', new Vector3(1, 0, 0)], ['behind', new Vector3(0, 0, 1)], ['above', new Vector3(0, 1, 0.01)]]
    const offsets: bigint[] = [0n, 1n, 3n, 1000n, 1n << 20n, 1n << 40n, 1n << 70n, (1n << 83n) - 1n]
    const zooms = [0, 1, 20, 33, 60, 79, 80, MAX_SCALE_EXP]
    // One target, moved for each case: the projector and the HUD mounted once, as in the app.
    const t: CyberTarget = { id: WELL_TARGET, label: 'WELL', color: '#ffd23f', at: me }
    const proj = await project([t], cameraLooking())
    const h = await hud([t])
    let checked = 0
    for (const scaleExp of zooms) {
      for (const off of offsets) {
        for (const [, look] of ways) {
          useCyberspace.setState({ anchor: me, scaleExp })
          // Out ahead along the scene's out axis (-z on screen), up and to the side a little.
          t.at = { x: me.x + off / 3n, y: me.y + off / 5n, z: me.z + off }
          runFrames(cameraLooking(look))
          const s = targetScreens[WELL_TARGET]
          const what = `2^${scaleExp}, ${off} off, looking ${String(look.toArray())}`
          for (const v of [s.x, s.y, s.vx, s.vy, s.vz]) expect(Number.isFinite(v), what).toBe(true)
          // And the HUD draws it inside the window: on the thing, at an edge or pointing the way round.
          hudFrame()
          const p = placeOf(WELL_TARGET)
          expect(p, what).not.toBeNull()
          expect(p!.x, what).toBeGreaterThanOrEqual(0); expect(p!.x, what).toBeLessThanOrEqual(W)
          expect(p!.y, what).toBeGreaterThanOrEqual(0); expect(p!.y, what).toBeLessThanOrEqual(H)
          expect(['on', 'off', 'back']).toContain(markers.get(WELL_TARGET)!.dataset.mode)
          // Never faded: no opacity of its own.
          expect(markers.get(WELL_TARGET)!.style.opacity ?? '').toBe('')
          checked++
        }
      }
    }
    await h.unmount()
    await proj.unmount()
    expect(checked).toBe(zooms.length * offsets.length * ways.length)
  })

  // Where the name and distance stand: right of the chevron, or left of it when flipped (lib/behindMarker mirrorReach;
  // the reach of a body not measured yet, hud/Targets.tsx BODY_GUESS).
  const labelBox = (id: string): { left: number; top: number; right: number; bottom: number } => {
    const p = placeOf(id)!
    const r = reachFor(96, 20)
    const flip = markers.get(id)!.dataset.flip === 'yes'
    return flip ? { left: p.x - r.right, top: p.y + r.top, right: p.x - r.left, bottom: p.y + r.bottom } : { left: p.x + r.left, top: p.y + r.top, right: p.x + r.right, bottom: p.y + r.bottom }
  }
  const aim = (x: number, y: number, behind = false): void => {
    targetScreens[WELL_TARGET] = { x, y, onScreen: false, behind, vx: x, vy: y, vz: behind ? 1 : -0.2, distance: 3_400n, chosen: 'well' } as (typeof targetScreens)[string]
  }
  afterEach(() => { W = 390; H = 844; hudGuards.list = []; delete targetScreens[WELL_TARGET] })

  it('off the screen to any side, at any size, its name and distance stay whole on the screen', async () => {
    const t: CyberTarget = { id: WELL_TARGET, label: 'SMALL WILD WELL AB12', color: '#ffd23f', at: { x: 0n, y: 0n, z: 0n } }
    for (const [w, h] of [[360, 800], [390, 844], [915, 412], [1440, 900]]) {
      W = w; H = h
      const m = await hud([t])
      for (const [x, y] of [[6, 0], [6, 0.9], [6, -0.9], [-6, 0], [0, 6], [0, -6], [6, 6], [-6, -6], [6, -6], [-6, 6], [1.4, 0.2]]) {
        aim(x, y)
        hudFrame(); hudFrame()
        const b = labelBox(WELL_TARGET)
        const what = `${w}x${h}, aimed ${x},${y}: ${JSON.stringify(b)}`
        expect(markers.get(WELL_TARGET)!.dataset.mode, what).toBe('off')
        expect(b.left, what).toBeGreaterThanOrEqual(0); expect(b.right, what).toBeLessThanOrEqual(w)
        expect(b.top, what).toBeGreaterThanOrEqual(0); expect(b.bottom, what).toBeLessThanOrEqual(h)
        // Off to the right, the name stands left of the chevron, as on a desktop.
        if (x > 1) expect(markers.get(WELL_TARGET)!.dataset.flip, what).toBe('yes')
      }
      await m.unmount()
    }
  })

  it('its name is never under the HUD in a corner (the compass, top right): it turns the other way, or moves along', async () => {
    const t: CyberTarget = { id: WELL_TARGET, label: 'SMALL WILD WELL AB12', color: '#ffd23f', at: { x: 0n, y: 0n, z: 0n } }
    const compass = { left: 250, top: 12, right: 378, bottom: 140 }
    hudGuards.list = [{ box: compass }]
    const m = await hud([t])
    // Straight up a little right of the middle: the chevron on the top edge, its name heading into the compass.
    for (const x of [0.05, 0.2, 0.4, 0.6, 2]) {
      aim(x, 6)
      hudFrame(); hudFrame()
      const b = labelBox(WELL_TARGET)
      const what = `aimed ${x}: ${JSON.stringify(b)}`
      const under = b.left < compass.right && compass.left < b.right && b.top < compass.bottom && compass.top < b.bottom
      expect(under, what).toBe(false)
      expect(b.left, what).toBeGreaterThanOrEqual(0); expect(b.right, what).toBeLessThanOrEqual(W)
    }
    await m.unmount()
  })

  it('a point the projection cannot divide is pointed at by its bearing, and one on the camera is dead ahead', () => {
    const axis = { x: 0, y: 0 }
    expect(screenPoint(0.25, -0.5, false, axis, { x: 0, y: 0, z: -1 }, 1)).toEqual({ x: 0.25, y: -0.5, ahead: false })
    // Behind: mirrored about the line of sight, as before.
    expect(screenPoint(0.25, -0.5, true, axis, { x: 0, y: 0, z: 1 }, 1)).toEqual({ x: -0.25, y: 0.5, ahead: false })
    const right = screenPoint(NaN, NaN, false, axis, { x: 1, y: 0, z: 0 }, 1)
    expect(right.ahead).toBe(false)
    expect(right.x).toBeGreaterThan(1)
    expect(right.y).toBe(0)
    const up = screenPoint(Infinity, -Infinity, true, axis, { x: 0, y: 2, z: 0 }, 2)
    expect(up.y).toBeGreaterThan(1)
    expect(screenPoint(NaN, NaN, false, axis, { x: 0, y: 0, z: 0 }, 1)).toEqual({ x: 0, y: 0, ahead: true })
  })

  it('a well target right on the camera is drawn dead ahead, on the screen', async () => {
    useCyberspace.setState({ anchor: { x: 1000n, y: 1000n, z: 1000n }, scaleExp: 0 })
    // A camera standing exactly on the gibson's centre the marker points at (render [0, 0, 0]).
    const camera = new PerspectiveCamera(55, 390 / 844, 0.1, 6000)
    camera.position.set(0, 0, 0)
    camera.lookAt(0, 0, -1)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()
    const m = await project([{ id: WELL_TARGET, label: 'WELL', color: '#ffd23f', at: { x: 1000n, y: 1000n, z: 1000n } }], camera)
    const s = targetScreens[WELL_TARGET]
    expect(s.onScreen).toBe(true)
    expect([s.x, s.y].every(Number.isFinite)).toBe(true)
    await m.unmount()
  })
})

const classed = (m: { all: () => Host[] }, cls: string): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(' ').includes(cls))
const under = (h: Host): Host[] => [h, ...h.children.flatMap((c) => (typeof c === 'string' ? [] : under(c)))]
const buttonsIn = (h: Host): Host[] => under(h).filter((x) => x.type === 'button')

describe('TARGET on the chip and in the details', () => {
  it('a wild well\'s row: DETAILS, WATCH and TARGET; TARGET sets it as the HUD target and again takes it off', async () => {
    useCyberspace.setState({ cursor: wildCentreAt(well, NOW), plane: well.plane })
    useWildWells.setState({ wells: [well] })
    checkWildHere()
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    const row = classed(m, 'welllist__row--wild')[0]
    expect(buttonsIn(row).map(textOf)).toEqual(['DETAILS', 'WATCH', 'TARGET'])
    const target = buttonsIn(row)[2]
    expect(String(target.props.className).split(' ')).toEqual(expect.arrayContaining(['auroralist__choice', 'chamfered']))
    expect(target.props['aria-pressed']).toBe(false)
    await m.press('TARGET'); await settle()
    expect(useStarredChunks.getState().well).toMatchObject({ kind: 'wild', id: well.id })
    expect(m.buttons('TARGET')[0].props['aria-pressed']).toBe(true)
    expect(String(m.buttons('TARGET')[0].props.className)).toContain('is-on')
    // Its DETAILS under it have no second TARGET: the row has it.
    await m.press('DETAILS'); await settle()
    expect(m.buttons('TARGET')).toHaveLength(1)
    await m.press('TARGET'); await settle()
    expect(useStarredChunks.getState().well).toBeNull()
    expect(published.n).toBe(0)
    await m.unmount()
  })

  it('a test copy of a wild well can be targeted too: it is followed by itself, not by its id', async () => {
    const copy = { ...well, id: `near:${well.id}@1,2,3` }
    useCyberspace.setState({ cursor: wildCentreAt(copy, NOW), plane: copy.plane })
    useWildWells.setState({ wells: [copy] })
    checkWildHere()
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    expect(m.buttons('TARGET')[0].props.disabled).toBeFalsy()
    await m.press('TARGET'); await settle()
    const t = wellTargetMarker(useStarredChunks.getState().well, copy.plane, () => clock)!
    expect(t.track!()).toEqual(wildCentreAt(copy, NOW))
    await m.unmount()
  })

  it('your placed well\'s row: its strengths, TARGET and PICK UP; TARGET puts the marker where it stands', async () => {
    const at = { x: 1n << 70n, y: 1n << 60n, z: 1n << 72n }
    const w = placed(me(), 'cd34'.padEnd(64, '0'), at, 4)
    useGravityWells.setState({ owners: [{ owner: me(), wells: [w] }] })
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    const acts = classed(m, 'welllist__wellacts')[0]
    expect(buttonsIn(acts).map((b) => b.props['aria-label'] ?? textOf(b))).toEqual(['0.5X', '1X', '2X', 'TARGET', 'Pick it up'])
    await m.press('TARGET'); await settle()
    expect(useStarredChunks.getState().well).toEqual({ kind: 'placed', id: placementKey(w), event: w.id, at, plane: 0 })
    useCyberspace.setState({ anchorPlane: 0 })
    expect(wellTargetMarker(useStarredChunks.getState().well, 0)).toMatchObject({ id: WELL_TARGET, at, label: `WELL ${placedCode(w.id)}` })
    await m.unmount()
  })

  it('someone else\'s placed well has TARGET on its own line, after its facts', () => {
    // Their row's switch needs a page to mount (radix): read from the source, as hud/__tests__ wellCard does.
    const src = readFileSync(new URL('../AuroraChip.tsx', import.meta.url), 'utf8')
    expect(src).toMatch(/<PlacedEffect cores=\{w\.cores\} \/>\s*<\/span>\s*<span className="welllist__wellacts welllist__wellacts--theirs">\s*<WellTargetButton target=\{\(\) => placedTarget\(w\)\} className="welllist__target" \/>\s*<\/span>/)
  })

  it('the CODEX\'s details: VIEW WELL, VIEW HOME, ORBIT, TARGET and UNWATCH; five in two rows of three', async () => {
    useCyberspace.setState({ cursor: wildCentreAt(well, NOW), plane: well.plane })
    useWildWatch.setState({ owner: me(), record: { v: 1, watched: { [well.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } } })
    localStorage.setItem(WILD_WATCH_PREFIX + me(), JSON.stringify(useWildWatch.getState().record))
    const m = await mount(createElement(CodexWells))
    const row = classed(m, 'codexwatch__row--well')[0]
    expect(buttonsIn(row).map(textOf)).toEqual(['VIEW WELL', 'VIEW HOME', 'ORBIT', 'TARGET', 'UNWATCH'])
    await m.press('TARGET'); await settle()
    expect(useStarredChunks.getState().well).toMatchObject({ kind: 'wild', id: well.id })
    expect(m.buttons('TARGET')[0].props['aria-pressed']).toBe(true)
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.codexwatch__hit--well > \.codexwatch__acts:has\(> :nth-child\(5\)\) \{ grid-template-columns: repeat\(3, 1fr\); \}/)
    expect(css).toMatch(/\.welllist__wildacts \{ flex: 1 0 100%; display: grid; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); gap: 6px; \}/)
    expect(published.n).toBe(0)
    await m.unmount()
  })
})
