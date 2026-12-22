/**
 * portal.test.ts - PORTALS' pure half (lib/portal.ts; DECK-0003 §1.20, §3.6):
 * the surface flag, the placement tag, the destination typed or pasted, a
 * build holding a portal as a part, each window's box, and entering one
 * (stepping onto a pad, through a ring, or past them).
 */

import { describe, expect, it } from 'vitest'
import { fromPayload, toPayload, type ShardModel } from 'sno-core/shards'
import { resolveParts } from 'sno-core/parts'
import { positionHex } from '../events'
import { blocks } from '../walkConstrain'
import {
  cleanLabel, containsPortal, portalIn, cutLabel, entered, etaLabel, inBox, isPortal, parseDestination, passesThrough, portalBoxes, portalEta, portalTag,
  portalTo, readPortalTag, withPortalFlag, withPortalTag,
} from '../portal'
import type { Position } from '../space'

const ME = 'a'.repeat(64)

/** A flat square, `half` gibsons each way in X and Z at Y 0, at unit 0: a pad. */
function padPayload(half = 2, portal = true): Record<string, unknown> {
  return {
    v: 2, name: 'pad', unit: 0, mode: 'solid',
    vertices: [[-half, 0, -half], [half, 0, -half], [half, 0, half], [-half, 0, half]],
    colors: [1, 1, 1, 1],
    faces: [[0, 1, 2], [0, 2, 3]],
    ...(portal ? { portal: true } : {}),
  }
}

/** An upright square in X and Y at Z 0: the window of a ring. */
function windowPayload(): Record<string, unknown> {
  return {
    v: 2, name: 'window', unit: 0, mode: 'solid',
    vertices: [[-2, -2, 0], [2, -2, 0], [2, 2, 0], [-2, 2, 0]],
    colors: [1, 1, 1, 1],
    faces: [[0, 1, 2], [0, 2, 3]],
    portal: true,
  }
}

function model(p: Record<string, unknown>, id = 'm'): ShardModel {
  const m = fromPayload(p, id)
  if (!m) throw new Error('payload refused')
  return { ...m, author: ME }
}

/** A frame (a bar of its own) placing the window as a part, carried in its table, at (10, 3, 0) ticks*120 and turned 90 about Y. */
function framed(turnY = 90): ShardModel {
  const addr = `33331:${ME}:win`
  return model({
    v: 2, name: 'frame', unit: 0, mode: 'solid',
    vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], colors: [2, 2, 2], faces: [[0, 1, 2]],
    refs: [['a', addr]],
    parts: [[0, 10 * 120, 3 * 120, 0, 0, turnY, 0, 0]],
    objects: { [addr]: windowPayload() },
  }, 'frame')
}

const AT: Position = { x: 1000n, y: 500n, z: 2000n }
const P = (x: bigint, y: bigint, z: bigint): Position => ({ x: AT.x + x, y: AT.y + y, z: AT.z + z })

describe('the surface flag (§1.20)', () => {
  it('is exactly true, read from the payload, and kept through a write', () => {
    expect(isPortal(model(padPayload()))).toBe(true)
    expect(isPortal(model(padPayload(2, false)))).toBe(false)
    expect(isPortal(model({ ...padPayload(2, false), portal: 'true' }))).toBe(false)
    expect(isPortal(model({ ...padPayload(2, false), portal: 1 }))).toBe(false)
    const on = withPortalFlag(model(padPayload(2, false)), true)
    expect((toPayload(on) as unknown as Record<string, unknown>).portal).toBe(true)
    const off = withPortalFlag(on, false)
    expect('portal' in (toPayload(off) as unknown as Record<string, unknown>)).toBe(false)
  })

  it('is never a wall, whatever its constrain', () => {
    expect(blocks(model({ ...padPayload(), constrain: 'all' }))).toBe(false)
    expect(blocks(model({ ...padPayload(2, false), constrain: 'all' }))).toBe(true)
  })
})

describe('the placement tag (§3.6)', () => {
  const hex = positionHex({ x: 5n, y: 6n, z: 7n }, 1)

  it('reads a coordinate and its label, the plane from its low bit', () => {
    const to = readPortalTag([['C', 'x'], ['portal', hex, 'Upper deck'], ['-']])
    expect(to?.position).toEqual({ x: 5n, y: 6n, z: 7n })
    expect(to?.plane).toBe(1)
    expect(to?.label).toBe('Upper deck')
  })

  it('reads uppercase hex, truncates a long label, and refuses what is not a coordinate', () => {
    expect(readPortalTag([['portal', hex.toUpperCase()]])?.hex).toBe(hex)
    expect(readPortalTag([['portal', hex, 'y'.repeat(40)]])?.label).toBe('y'.repeat(32))
    expect(readPortalTag([['portal', hex.slice(1)]])).toBeNull()
    expect(readPortalTag([['portal']])).toBeNull()
    expect(readPortalTag([])).toBeNull()
  })

  it('is written before NIP-70 `-`, once, with no empty label, and taken off for none', () => {
    const tags = [['C', 'c'], ['-']]
    expect(withPortalTag(tags, { hex, label: '' })).toEqual([['C', 'c'], ['portal', hex], ['-']])
    const two = withPortalTag(withPortalTag(tags, { hex, label: 'A' }), { hex, label: 'B' })
    expect(two.filter((t) => t[0] === 'portal')).toEqual([['portal', hex, 'B']])
    expect(withPortalTag(two, null)).toEqual(tags)
    expect(portalTag({ hex, label: '  far   away ' })).toEqual(['portal', hex, 'far away'])
  })

  it('takes a destination typed or pasted: 64 hex or a /C/ link, never a region prefix', () => {
    expect(parseDestination(hex)).toBe(hex)
    expect(parseDestination(`https://onosendai.tech/C/${hex.toUpperCase()}`)).toBe(hex)
    expect(parseDestination(`C/${hex}/`)).toBe(hex)
    expect(parseDestination(`0x${hex}`)).toBe(hex)
    expect(parseDestination(hex.slice(0, 12))).toBeNull()
    expect(parseDestination('cafe')).toBeNull()
  })
})

describe('a build holding a portal', () => {
  it('finds it on the shard itself, in a part carried in its table, or through the lookup', () => {
    expect(containsPortal(model(padPayload()))).toBe(true)
    expect(containsPortal(framed())).toBe(true)
    const byRef = model({ v: 2, name: 'f', unit: 0, mode: 'solid', vertices: [[0, 0, 0]], colors: [1], faces: [], refs: [['a', `33331:${ME}:w2`]], parts: [[0, 0, 0, 0, 0, 0, 0, 0]] })
    expect(containsPortal(byRef)).toBe(false)
    expect(containsPortal(byRef, () => model(windowPayload()))).toBe(true)
    expect(containsPortal(model(padPayload(2, false)))).toBe(false)
  })

  it('says when it cannot know: a part not in hand is neither a portal nor not one', () => {
    const byRef = model({ v: 2, name: 'f', unit: 0, mode: 'solid', vertices: [[0, 0, 0]], colors: [1], faces: [], refs: [['a', `33331:${ME}:w2`]], parts: [[0, 0, 0, 0, 0, 0, 0, 0]] })
    expect(portalIn(byRef)).toBeNull()
    expect(portalIn(byRef, () => model(windowPayload()))).toBe(true)
    expect(portalIn(byRef, () => model(padPayload(2, false)))).toBe(false)
    expect(portalIn(model(padPayload(2, false)))).toBe(false)
  })
})

describe('the box a walker enters (§1.20)', () => {
  it('a flat pad: one gibson above its face is in, beside its edge is not', () => {
    const [box] = portalBoxes(model(padPayload()), [], AT)
    expect(box.thin).toBe('y')
    expect(inBox(P(0n, 1n, 0n), box)).toBe(true)
    expect(inBox(P(2n, 1n, 2n), box)).toBe(true)
    expect(inBox(P(3n, 1n, 0n), box)).toBe(false)
    expect(inBox(P(0n, 2n, 0n), box)).toBe(false)
    // A walker on the floor walking past the edge of the pad never enters.
    expect(entered(P(3n, 1n, -4n), P(3n, 1n, 4n), box)).toBe(false)
    // Stepping onto it does.
    expect(entered(P(3n, 1n, 0n), P(2n, 1n, 0n), box)).toBe(true)
  })

  it('a corner pad (DECK-0003 §1.21) holds exactly the gibsons it is drawn over, as a centre pad does (review of #988, M1)', () => {
    // Built on the bench from its origin, 2 by 2 along +X and Cyberspace +Z (the payload's -Z): drawn over gibsons 0..1 on X and Z.
    const corner = model({ ...padPayload(), vertices: [[0, 0, 0], [2, 0, 0], [2, 0, -2], [0, 0, -2]], origin: 'corner' })
    const [box] = portalBoxes(corner, [], AT)
    expect(box.thin).toBe('y')
    expect([box.lo.x - AT.x, box.hi.x - AT.x, box.lo.z - AT.z, box.hi.z - AT.z]).toEqual([0n, 1n, 0n, 1n])
    // On it, one gibson above its face: in. Beside its edges, on either side: out.
    expect(inBox(P(0n, 0n, 0n), box)).toBe(true)
    expect(inBox(P(1n, 0n, 1n), box)).toBe(true)
    expect(inBox(P(2n, 0n, 0n), box)).toBe(false)
    expect(inBox(P(-1n, 0n, 0n), box)).toBe(false)
    expect(inBox(P(0n, 0n, 2n), box)).toBe(false)
    expect(inBox(P(0n, 0n, -1n), box)).toBe(false)
    // The same payload drawn from the centre is half a gibson up every axis, and its box with it: unchanged from before the field.
    const centre = model({ ...padPayload(), vertices: [[0, 0, 0], [2, 0, 0], [2, 0, -2], [0, 0, -2]] })
    const [old] = portalBoxes(centre, [], AT)
    expect([old.lo.x - AT.x, old.hi.x - AT.x, old.lo.z - AT.z, old.hi.z - AT.z]).toEqual([0n, 2n, 0n, 2n])
  })

  it('a window placed as a part inside a frame: its box from its placement, not the frame', async () => {
    const frame = framed()
    const placed = await resolveParts(frame, async () => null, { author: ME })
    const boxes = portalBoxes(frame, placed, AT)
    expect(boxes).toHaveLength(1)
    const [b] = boxes
    // Turned 90 about Y, the window faces along X: thin in X, 4 across in Z.
    expect(b.thin).toBe('x')
    expect(b.lo.x).toBe(AT.x + 9n)
    expect(b.hi.x).toBe(AT.x + 11n)
    expect(b.hi.z - b.lo.z).toBe(4n)
    expect(b.lo.y).toBe(AT.y + 1n)
    expect(b.hi.y).toBe(AT.y + 5n)
    // The frame's own bar is no window.
    expect(inBox(P(0n, 0n, 0n), b)).toBe(false)
  })

  it('a step that jumps clean across a thin window passes through it; one beside it does not', async () => {
    const frame = framed()
    const placed = await resolveParts(frame, async () => null, { author: ME })
    const [b] = portalBoxes(frame, placed, AT)
    // A coarse step of 8 along X through the opening.
    expect(passesThrough(P(6n, 3n, 0n), P(14n, 3n, 0n), b)).toBe(true)
    expect(entered(P(6n, 3n, 0n), P(14n, 3n, 0n), b)).toBe(true)
    // The same step 5 gibsons to the side.
    expect(entered(P(6n, 3n, 5n), P(14n, 3n, 5n), b)).toBe(false)
    // Over the top of it.
    expect(entered(P(6n, 9n, 0n), P(14n, 9n, 0n), b)).toBe(false)
  })
})

describe('what ENTER says', () => {
  it('a short hop has a time from the benchmark; past the ceiling it is a route', () => {
    const from = { x: 1000n, y: 1000n, z: 1000n }
    const near = portalEta(from, { x: 1040n, y: 1001n, z: 1003n }, 0, 20, { 4: 1, 6: 4, 8: 16 })
    expect(near.oneHop).toBe(true)
    expect(near.seconds).not.toBeNull()
    const far = portalEta(from, { x: 1n << 60n, y: 3n, z: 9n }, 0, 20, { 4: 1 })
    expect(far).toEqual({ oneHop: false, seconds: null })
    expect(portalEta(from, { x: 1001n, y: 1000n, z: 1000n }, 0, 20, undefined)).toEqual({ oneHop: true, seconds: null })
    expect(etaLabel(0.3)).toBe('under 1 s')
    expect(etaLabel(4.4)).toBe('4 s')
    expect(etaLabel(600)).toBe('10 min')
    expect(etaLabel(null)).toBeNull()
  })

  it('a destination keeps its plane', () => {
    const to = portalTo(positionHex({ x: 1n, y: 2n, z: 3n }, 1), ' Home ')
    expect(to.plane).toBe(1)
    expect(to.label).toBe('Home')
  })
})

describe('review of #1013', () => {
  it('a label is cut by code points, never in half', () => {
    const emoji = '🌀'.repeat(40)
    expect([...cleanLabel(emoji)].length).toBe(32)
    expect(cleanLabel(emoji)).toBe('🌀'.repeat(32))
    expect(cutLabel('a'.repeat(31) + '🌀🌀')).toBe('a'.repeat(31) + '🌀')
  })

  it('the thinnest axis: a tie goes to X, then Y, then Z', () => {
    const cube = model({ v: 2, name: 'cube', unit: 0, mode: 'solid', vertices: [[0, 0, 0], [2, 0, 0], [0, 2, 0], [0, 0, 2], [2, 2, 2]], colors: [1, 1, 1, 1, 1], faces: [[0, 1, 2]], portal: true })
    expect(portalBoxes(cube, [], AT)[0].thin).toBe('x')
    const slab = model({ v: 2, name: 'slab', unit: 0, mode: 'solid', vertices: [[0, 0, 0], [4, 0, 0], [0, 2, 0], [0, 0, 2]], colors: [1, 1, 1, 1], faces: [[0, 1, 2]], portal: true })
    expect(portalBoxes(slab, [], AT)[0].thin).toBe('y')
  })

  it('a shard snapped to the Earth turns its window with its pose', () => {
    const win = model(windowPayload())
    expect(portalBoxes(win, [], AT)[0].thin).toBe('z')
    // A quarter turn about Y: X and Z trade places.
    const quarter = [0, 0, 1, 0, 1, 0, -1, 0, 0] as const
    const [b] = portalBoxes(win, [], AT, quarter)
    expect(b.thin).toBe('x')
    expect(b.hi.z - b.lo.z).toBe(4n)
  })
})

describe('re-review of #1013: the tag read as the spec reference reads it', () => {
  const hex = positionHex({ x: 5n, y: 6n, z: 7n }, 0)
  it('no spaces around the destination; the label cut as written, nothing folded', () => {
    expect(readPortalTag([['portal', ` ${hex}`]])).toBeNull()
    expect(readPortalTag([['portal', `${hex} `]])).toBeNull()
    expect(readPortalTag([['portal', hex, '  two  spaces ']])?.label).toBe('  two  spaces ')
    expect(readPortalTag([['portal', 'nope'], ['portal', hex, 'later']])).toBeNull()
    expect(readPortalTag([['portal', hex, '🌀'.repeat(40)]])?.label).toBe('🌀'.repeat(32))
    // What is typed or pasted keeps its spaces trimmed.
    expect(parseDestination(`  ${hex}  `)).toBe(hex)
  })
})
