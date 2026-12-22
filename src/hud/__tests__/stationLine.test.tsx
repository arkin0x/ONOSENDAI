/**
 * stationLine.test.tsx - the View panel's STATION (hud/StationLine.tsx) and what it is worked out from
 * (lib/hyperspace/nearStation.ts; owner, 2026-12-21: "STATION: BLOCK <X>, hX away from here ... easy to find out what
 * block you need to travel to and if that trip is possible"): the nearest stop in either plane, its distance as hX, the
 * trip judged by the rule HOP HERE's TOO FAR goes by, nothing looked up while the view moves, and a tap that sets the
 * ride's destination, never over one already set.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() } }
})
vi.mock('../../lib/workers', async (orig) => ({ ...(await orig() as object), postProof: () => {}, cancelProof: () => {} }))
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
const line = vi.hoisted(() => ({ index: null as unknown, asked: 0 }))
vi.mock('../../store/useHyperspace', async (o) => ({ ...(await o() as object), getStopIndex: () => { line.asked++; return line.index } }))
const ride = vi.hoisted(() => ({ issue: null as string | null }))
vi.mock('../../lib/proofCapability', async (o) => ({ ...(await o() as object), rideCapabilityIssue: () => ride.issue }))

import { createElement, useState } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { xyzToCoord } from 'cyberspace-core'
import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { buildIndex } from '../../lib/hyperspace/station'
import type { Stop } from '../../lib/hyperspace/stops'
import { nearStation, stationTrip } from '../../lib/hyperspace/nearStation'
import { localOnly } from '../../lib/movePlan'
import { useCalibration } from '../../lib/calibration'
import { useCyberspace } from '../../store/useCyberspace'
import { useHyperspace } from '../../store/useHyperspace'
import { useToast } from '../../store/useToast'
import { StationLine, TRIP_WORDS } from '../StationLine'
import { VIEW_SETTLE_MS } from '../routePreview'

const at = (x: bigint, y = 0n, z = 0n): { x: bigint; y: bigint; z: bigint } => ({ x, y, z })
function port(height: number, p: { x: bigint; y: bigint; z: bigint }): Stop {
  const c = xyzToCoord(p.x, p.y, p.z, 1)
  return { height, kind: 'port', merkleRoot: c.toString(16).padStart(64, '0'), blockHash: null, coordExact: c, coordApprox: c }
}
const FAR = 1n << 80n
const A = at(FAR, FAR, FAR)
const B = at(3n * (1n << 78n), 5n, 5n)
const STOPS = [port(700_001, A), port(812_345, B)]
const READY = { status: 'ready' as const, loaded: 900000, total: 900000, error: null, source: 'relay' as const }
const LIMITS = { max_hop_height: 30, max_sidestep_height: 31, hop_min_msats: 1000, deposit_min_msats: 1000, deposit_max_msats: 1, invoice_ttl_seconds: 600, hop_proof_version: 2 }
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const button = (m: Mounted): Host => m.all().find((h) => h.type === 'button')!
const fetchReal = useCyberspace.getState().fetchCloudLimits
const setLimits = (limits: unknown): void => useCyberspace.setState((s) => ({ cloud: { ...s.cloud, limits: limits as never } }))

/** The line with a view that can be moved from outside. */
let move: (p: { x: bigint; y: bigint; z: bigint }) => void = () => {}
function Moving({ start }: { start: { x: bigint; y: bigint; z: bigint } }): JSX.Element {
  const [p, set] = useState(start)
  move = set
  return createElement(StationLine, { position: p, plane: 0 })
}

beforeEach(() => {
  line.index = buildIndex(STOPS)
  line.asked = 0
  ride.issue = null
  useCalibration.setState({ hopHeight: 17, sidestepHeight: 24 })
  useHyperspace.setState({ sync: READY, tipHeight: 900000, destination: null, indexVersion: 1 })
  useCyberspace.setState({ position: at(1n, 1n, 1n), fetchCloudLimits: vi.fn(async () => {}) })
  setLimits(LIMITS)
})
afterEach(() => {
  useHyperspace.setState({ sync: { ...READY, status: 'idle' }, tipHeight: null, destination: null })
  useCyberspace.setState({ fetchCloudLimits: fetchReal })
  setLimits(null)
})

describe('the station of a place', () => {
  it('is the stop in the smallest aligned cube with it, in either plane, and its distance that cube\'s height', () => {
    const index = buildIndex(STOPS)
    for (const plane of [0, 1] as const) {
      expect(nearStation(index, at(A.x + 1000n, A.y, A.z), plane)).toEqual({ height: 700_001, at: A, distance: 10 })
    }
    expect(nearStation(index, B, 1)?.distance).toBe(0)
    expect(nearStation(buildIndex([]), A, 1)).toBeNull()
  })

  it('stays quick on a full line', () => {
    let s = 7
    const rnd = (): bigint => { let v = 0n; for (let i = 0; i < 6; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; v = (v << 15n) | BigInt(s >>> 17) } return v & ((1n << 85n) - 1n) }
    const index = buildIndex(Array.from({ length: 60_000 }, (_, h) => port(h, at(rnd(), rnd(), rnd()))))
    const places = Array.from({ length: 200 }, () => at(rnd(), rnd(), rnd()))
    const t = performance.now()
    for (const p of places) nearStation(index, p, 0)
    const each = (performance.now() - t) / places.length
    console.info(`nearStation: ${each.toFixed(3)} ms a place over 60,000 ports`)
    expect(each).toBeLessThan(20)
  })
})

describe('whether the trip can be made', () => {
  const trip = (distance: number, over: Partial<Parameters<typeof stationTrip>[0]> = {}) =>
    stationTrip({ here: at(1n), station: A, place: at(A.x + (1n << BigInt(distance - 1)), A.y, A.z), ceilings: { hop: 17, sidestep: 24, cloudHop: 30, cloudSidestep: 31 }, capsKnown: true, canRide: () => true, ...over })

  it('turns on the tallest boundary between the station and the place: this machine\'s reach, or HOSAKA\'s', () => {
    expect([10, 24, 25, 31, 32, 79].map((d) => trip(d))).toEqual(['ride', 'ride', 'ride', 'ride', 'far', 'far'])
    const alone = { ceilings: localOnly(17, 24) }
    expect([24, 25].map((d) => trip(d, alone))).toEqual(['ride', 'far'])
    expect(trip(25, { ...alone, capsKnown: false })).toBe('asking')
  })

  it('a place you can walk to needs no ride; a browser that cannot ride says so, and is asked only then', () => {
    const canRide = vi.fn(() => false)
    expect(trip(79, { here: at(A.x + (1n << 78n) + 9n, A.y, A.z), canRide })).toBe('walk')
    expect(trip(79, { canRide })).toBe('far')
    expect(canRide).not.toHaveBeenCalled()
    expect(trip(10, { canRide })).toBe('no-ride')
  })
})

describe('the line', () => {
  it('says the block, how far it is and whether the trip can be made, and a tap sets the destination', async () => {
    const m = await mount(createElement(StationLine, { position: at(A.x + 1000n, A.y, A.z), plane: 0 }))
    try {
      expect(textOf(button(m))).toBe('STATION: BLOCK 700001, h10 away from hereIN REACH')
      ;(button(m).props.onClick as () => void)()
      expect(useHyperspace.getState().destination).toBe(700_001)
      // Another destination already set is kept, and said so.
      useHyperspace.getState().setDestination(5)
      ;(button(m).props.onClick as () => void)()
      expect(useHyperspace.getState().destination).toBe(5)
      expect(useToast.getState().toast?.label).toBe('Destination is block 5')
    } finally { await m.unmount() }
  })

  it('TOO FAR past everyone\'s reach, NO RIDES where the browser cannot ride', async () => {
    let m = await mount(createElement(StationLine, { position: at(A.x + (1n << 60n), A.y, A.z), plane: 1 }))
    expect(textOf(button(m))).toBe('STATION: BLOCK 700001, h61 away from hereTOO FAR')
    await m.unmount()
    ride.issue = 'no'
    m = await mount(createElement(StationLine, { position: at(A.x + 1000n, A.y, A.z), plane: 1 }))
    expect(textOf(button(m))).toContain(TRIP_WORDS['no-ride'].word)
    await m.unmount()
  })

  it('HOSAKA does not say how far it reaches: NO ANSWER, never TOO FAR, and it is asked again when the view next settles', async () => {
    setLimits(null)
    let answer: () => void = () => {}
    const asked = vi.fn(() => new Promise<void>((r) => { answer = r }))
    useCyberspace.setState({ fetchCloudLimits: asked })
    const m = await mount(createElement(Moving, { start: at(A.x + (1n << 27n), A.y, A.z) }))
    try {
      expect(textOf(button(m))).toContain('CHECKING')
      answer()
      await wait(10)
      expect(textOf(button(m))).toContain('NO ANSWER')
      expect(asked).toHaveBeenCalledTimes(1)
      // Still, it does not ask over and over.
      await wait(VIEW_SETTLE_MS + 60)
      expect(asked).toHaveBeenCalledTimes(1)
      move(at(A.x + (1n << 27n) + 1n, A.y, A.z))
      await wait(VIEW_SETTLE_MS + 60)
      expect(asked).toHaveBeenCalledTimes(2)
      expect(textOf(button(m))).toContain('CHECKING')
      setLimits(LIMITS)
      answer()
      await wait(10)
      expect(textOf(button(m))).toContain('IN REACH')
      expect(asked).toHaveBeenCalledTimes(2)
    } finally { await m.unmount() }
  })

  it('HOSAKA off: this device alone answers, and nobody is asked', async () => {
    setLimits(null)
    const asked = vi.fn(async () => {})
    const prefs = useCyberspace.getState().cloudPrefs
    useCyberspace.setState({ fetchCloudLimits: asked, cloudPrefs: { ...prefs, mode: 'off' } })
    const m = await mount(createElement(StationLine, { position: at(A.x + (1n << 27n), A.y, A.z), plane: 0 }))
    try {
      expect(textOf(button(m))).toContain('TOO FAR')
      expect(asked).not.toHaveBeenCalled()
    } finally { await m.unmount(); useCyberspace.setState({ cloudPrefs: prefs }) }
  })

  it('while the view moves it looks nothing up and keeps its words, dim and not to be tapped; still, it answers once', async () => {
    const m = await mount(createElement(Moving, { start: A }))
    try {
      const said = textOf(button(m))
      const before = line.asked
      for (let i = 1; i <= 12; i++) { move(at(B.x + BigInt(i), B.y, B.z)); await wait(8) }
      expect(line.asked).toBe(before)
      expect(textOf(button(m))).toBe(said)
      expect(button(m).props.disabled).toBe(true)
      expect(String(button(m).props.className)).toContain('is-moving')
      await wait(VIEW_SETTLE_MS + 60)
      expect(line.asked).toBe(before + 1)
      expect(textOf(button(m))).toContain('BLOCK 812345')
      expect(button(m).props.disabled).toBe(false)
    } finally { await m.unmount() }
  })

  it('names no block while the line syncs, on the same one line', async () => {
    useHyperspace.setState({ sync: { ...READY, status: 'syncing', loaded: 450, total: 1000 } })
    const m = await mount(createElement(StationLine, { position: A, plane: 1 }))
    try {
      expect(textOf(button(m))).toBe('STATION: line syncing 45%')
      expect(button(m).props.disabled).toBe(true)
      expect(line.asked).toBe(0)
    } finally { await m.unmount() }
    const css = readFileSync(join(__dirname, '..', '..', 'styles.css'), 'utf8')
    const rule = css.slice(css.indexOf('\n.stationline {'), css.indexOf('}', css.indexOf('\n.stationline {')))
    expect(rule).toContain('height: 28px')
    expect(rule).toContain('white-space: nowrap')
  })
})
