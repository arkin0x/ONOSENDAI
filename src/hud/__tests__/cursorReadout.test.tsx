/**
 * cursorReadout.test.tsx - VIEW's cursor readout (hud/CursorReadout.tsx; owner, 2026-12-13: "I am missing the cantor
 * ops, k, and LCA per axis we used to display when you were moving the cursor ... a new ui for the ops, k, LCA axes
 * could be designed for VIEW mode when the cursor is not on the avatar"; 2026-12-27: the cursor's distance, its K and
 * the rest).
 *
 * Up only in VIEW with the cursor off your avatar; its figures are estimateHopCost's for the two places (and its K the
 * place's terrainK, as POSITION and VIEW show it), in the plane the hop lands in; gone once the cursor is back on the
 * avatar. Where it stands beside the cursor, and how big: cursorTag.test.ts.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { estimateHopCost, terrainK } from 'cyberspace-core'
import { formatCellSize, formatCellSizeLong, formatDistance } from 'sno-core/scale'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

// As in coordK.test.ts: every store hook reads the live state, so a server render shows what the stores hold now.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

import { CursorReadout, cursorGibsons, gibsonWords, lcaTop, readoutFigures } from '../CursorReadout'
import { gibsonsBetween } from '../../lib/portal'
import { hopPlane, useCyberspace } from '../../store/useCyberspace'
import { useScan } from '../../store/useScan'
import { useHopHold } from '../../store/hopHold'
import type { Position } from '../../lib/space'

const cs = () => useCyberspace.getState()

/** What the readout shows: whether it is up, and each figure by its data-v. */
function plate(hidden = false): { up: boolean; v: Record<string, string> } {
  const html = renderToString(createElement(CursorReadout, { hidden }))
  const v: Record<string, string> = {}
  for (const m of html.matchAll(/data-v="(\w+)"[^>]*>([^<]*)</g)) v[m[1]] = m[2]
  return { up: /<div[^>]*class="cursortag[ "]/.test(html), v }
}

/** The readout's markup as rendered now. */
function html(): string {
  return renderToString(createElement(CursorReadout, {}))
}

/** The avatar at `position` (the store's own head place), the cursor at `cursor`. */
function place(position: Position, cursor: Position): void {
  useCyberspace.setState({ position, cursor })
}

afterEach(() => {
  cs().clearFocus()
  useScan.setState({ active: false })
  useHopHold.setState({ phase: null })
})

describe('when it shows', () => {
  it('not at your head, even with the cursor off the avatar: only VIEW has it', () => {
    const at = cs().position
    place(at, { ...at, x: at.x + 3n })
    expect(cs().viewing()).toBe(false)
    expect(plate().up).toBe(false)
  })

  it('in VIEW with the cursor off the avatar, and gone once it is back on it', () => {
    cs().viewHere()
    expect(cs().viewing()).toBe(true)
    const at = cs().position
    place(at, at)
    const home = plate()
    expect(home.up).toBe(false)
    expect(home.v.k).toBeUndefined()
    place(at, { x: at.x + 3n, y: at.y + 2n, z: at.z })
    expect(plate().up).toBe(true)
    place(at, at)
    expect(plate().up).toBe(false)
  })
})

describe('it steps aside', () => {
  it('while SCAN is on, while HOP HERE is held (its own panel says what the hop costs) and under the bag or a menu', () => {
    cs().viewHere()
    const at = cs().position
    place(at, { ...at, z: at.z - 5n })
    expect(plate().up).toBe(true)
    useScan.setState({ active: true })
    expect(plate().up).toBe(false)
    useScan.setState({ active: false })
    useHopHold.setState({ phase: 'holding' })
    expect(plate().up).toBe(false)
    useHopHold.setState({ phase: null })
    expect(plate(true).up).toBe(false)
    expect(plate().up).toBe(true)
  })
})

describe('its figures are estimateHopCost\'s', () => {
  const from = { x: 4096n, y: 0n, z: 0n }
  const to = { x: 4104n, y: 0n, z: 0n }

  it('for the spec\'s worked place, (4104, 0, 0) in dataspace: K 11, as POSITION and VIEW show it', () => {
    const f = readoutFigures(from, to, 0)
    const e = estimateHopCost(from.x, from.y, from.z, to.x, to.y, to.z, 0)
    expect(f.k).toBe(11)
    expect(f.k).toBe(terrainK(to.x, to.y, to.z, 0))
    expect(f.lca).toEqual({ x: e.lcaX, y: e.lcaY, z: e.lcaZ })
    expect(f.gibsons).toBe(8n)
    expect(f.distG).toBe('8 gibsons')
    expect(f.distM).toBe(formatDistance(8n))
  })

  it('in ideaspace the same X, Y and Z is another place, with its own K', () => {
    expect(readoutFigures(from, to, 1).k).toBe(6)
  })

  it('in a VIEW of the other plane, the figures of the plane the hop lands in, as HOP HERE prices it', () => {
    cs().viewHere()
    const own = cs().plane
    const other = own === 0 ? 1 : 0
    useCyberspace.setState({ anchorPlane: other })
    expect(cs().viewing()).toBe(true)
    expect(hopPlane(cs())).toBe(other)
    place(from, to)
    const e = estimateHopCost(from.x, from.y, from.z, to.x, to.y, to.z, other)
    const { up, v } = plate()
    expect(up).toBe(true)
    // (4104, 0, 0): K 11 in dataspace, 6 in ideaspace.
    expect(v.k).toBe(String(other === 0 ? 11 : 6))
    expect(v.k).toBe(String(e.terrainK))
    expect(v.ops).toBe(readoutFigures(from, to, other).ops)
    expect([v.x, v.y, v.z]).toEqual([String(e.lcaX), String(e.lcaY), String(e.lcaZ)])
    useCyberspace.setState({ anchorPlane: own })
    expect(plate().v.k).toBe(String(own === 0 ? 11 : 6))
  })

  it('in VIEW, the figures for your avatar and the cursor', () => {
    cs().viewHere()
    const at = cs().position
    const cur = { x: at.x + 1000n, y: at.y - 37n, z: at.z + (1n << 30n) }
    place(at, cur)
    const e = estimateHopCost(at.x, at.y, at.z, cur.x, cur.y, cur.z, cs().plane)
    const { up, v } = plate()
    expect(up).toBe(true)
    expect(v.k).toBe(String(e.terrainK))
    expect([v.x, v.y, v.z]).toEqual([String(e.lcaX), String(e.lcaY), String(e.lcaZ)])
    expect(v.ops).toBe(readoutFigures(at, cur, cs().plane).ops)
    expect(v.dist).toBe(readoutFigures(at, cur, cs().plane).distG)
  })

  it('OPS is the estimate\'s total, the terrain tree counted, compact', () => {
    const far = { x: 4096n + (1n << 20n), y: 5n, z: 0n }
    expect(readoutFigures(from, far, 0).ops).toMatch(/^\d+(\.\d+)?[KMGTPEZY]?$/)
  })
})

describe('the distance', () => {
  it('is spelled out in gibsons as SAVED and the wells say them: in full to 131,072, a power of 2 past it', () => {
    expect(gibsonWords(1n)).toBe('1 gibson')
    expect(gibsonWords(3n)).toBe('3 gibsons')
    expect(gibsonWords(999n)).toBe('999 gibsons')
    expect(gibsonWords(1040n)).toBe('1,040 gibsons')
    expect(gibsonWords(131_072n)).toBe('131,072 gibsons')
    expect(gibsonWords(1n << 84n)).toBe('2^84 gibsons')
    expect(gibsonWords(gibsonsBetween({ x: 0n, y: 0n, z: 0n }, { x: 1n << 84n, y: 1n << 84n, z: 1n << 84n }))).toBe('2^85 gibsons')
    for (const g of [999n, 123_456n, 999_999_999n, 1n << 52n, 1n << 84n, (1n << 85n) * 2n]) expect(gibsonWords(g).length).toBeLessThanOrEqual(15)
  })

  it('is gibsonsBetween\'s, near and far', () => {
    const a = { x: 10n, y: 20n, z: 30n }
    const cases: Position[] = [
      a,
      { x: 13n, y: 24n, z: 30n },
      { x: 10n - 16_777_215n, y: 20n + 16_777_215n, z: 30n - 16_777_215n },
      { x: 10n + 16_777_216n, y: 20n, z: 30n },
      { x: 1n << 84n, y: 3n, z: (1n << 85n) - 1n },
    ]
    for (const b of cases) expect(cursorGibsons(a, b)).toBe(gibsonsBetween(a, b))
    expect(cursorGibsons(a, { x: 13n, y: 24n, z: 30n })).toBe(5n)
  })
})

describe('its words (owner, 2026-12-28)', () => {
  it('the first line starts DIST, then the gibsons and the metric', () => {
    cs().viewHere()
    const at = cs().position
    const cur = { x: at.x + 13n, y: at.y, z: at.z }
    place(at, cur)
    const h = html()
    const first = h.match(/<span class="cursortag__line">(.*?)<\/span><span class="cursortag__line">/)?.[1] ?? ''
    expect(first).toMatch(/^<span class="cursortag__k">DIST<\/span><span class="cursortag__v" data-v="dist">13 gibsons<\/span><span class="cursortag__sub" data-v="metric">/)
    expect(plate().v.metric).toBe(formatDistance(13n))
  })

  it('the second line is OPS, K, then CELL', () => {
    cs().viewHere()
    const at = cs().position
    place(at, { ...at, x: at.x + 13n })
    const labels = [...html().matchAll(/class="cursortag__k">(\w+)</g)].map((m) => m[1])
    expect(labels).toEqual(['DIST', 'OPS', 'K', 'CELL', 'LCA'])
  })

  it('CELL is the cursor cell\'s width at the zoom, SCALE\'s CURSOR in short form, as the zoom changes', () => {
    cs().viewHere()
    const at = cs().position
    place(at, { ...at, x: at.x + 13n })
    const own = cs().scaleExp
    for (const exp of [0, 4, 33, 50, 85]) {
      useCyberspace.setState({ scaleExp: exp })
      // SCALE's CURSOR row is formatCellSizeLong of the same store scaleExp: the same figure, the unit's symbol.
      expect(plate().v.cell).toBe(formatCellSize(exp))
      expect(plate().v.cell.split(' ')[0]).toBe(formatCellSizeLong(exp).split(' ')[0])
    }
    useCyberspace.setState({ scaleExp: 0 })
    expect(plate().v.cell).toBe('116 pm')
    useCyberspace.setState({ scaleExp: own })
  })

  it('the short and long forms agree at every zoom', () => {
    for (let exp = 0; exp <= 85; exp++) expect(formatCellSize(exp).split(' ')[0]).toBe(formatCellSizeLong(exp).split(' ')[0])
  })

  it('LCA: the largest white, ties all white, the rest gray; no axis colours', () => {
    expect([...lcaTop({ x: 3, y: 9, z: 1 })]).toEqual(['y'])
    expect([...lcaTop({ x: 7, y: 2, z: 7 })]).toEqual(['x', 'z'])
    expect([...lcaTop({ x: 0, y: 0, z: 0 })]).toEqual(['x', 'y', 'z'])
    cs().viewHere()
    const at = cs().position
    const cur = { x: at.x + (1n << 20n), y: at.y + 2n, z: at.z }
    place(at, cur)
    const f = readoutFigures(at, cur, hopPlane(cs()), cs().scaleExp)
    const h = html()
    const lit = [...h.matchAll(/class="cursortag__axis( is-top)?" data-axis="(\w)"/g)].map((m) => [m[2], Boolean(m[1])])
    expect(lit.map(([a]) => a)).toEqual(['x', 'y', 'z'])
    const most = Math.max(f.lca.x, f.lca.y, f.lca.z)
    for (const [a, top] of lit) expect(top).toBe(f.lca[a as 'x' | 'y' | 'z'] === most)
    expect(lit.filter(([, top]) => top).length).toBeGreaterThan(0)
    expect(h).not.toMatch(/cursortag__axis--/)
  })
})
