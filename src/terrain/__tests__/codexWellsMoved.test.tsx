/**
 * codexWellsMoved.test.tsx - the CODEX's WELLS after the wild wells took their V1 name (2.66.0; owner, 2026-12-30:
 * "ship wells v1"). A watch from before has no name (lib/wildWells/watch.ts WELL_NAME): the well it named moved. It is
 * never read as the well its region holds now; the CODEX lists it once, under MOVED, and takes it off, saved (and so
 * synced); the next time the CODEX opens it is gone. A watch made under the name stays in WATCHING. Nothing is published.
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
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => { published.n++; return { ok: true } }),
  publish: vi.fn(async () => { published.n++; return { ok: true } }),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { createElement } from 'react'
import { mount, textOf, type Host } from '../../test/elementRoot'
import { CodexWells, MOVED_WORDS } from '../BagCodexWells'
import { useCyberspace } from '../../store/useCyberspace'
import { useTutorial } from '../../store/useTutorial'
import { useWildWells } from '../../store/useWildWells'
import { useWildWatch } from '../../store/wildWatch'
import { setWildClockForTest } from '../../store/wildClock'
import { setWildWellsSwitchForTest } from '../../lib/wildWells/switch'
import { TIERS, T0_MS, wellOf, type WildWell } from '../../lib/wildWells/wildWells'
import { WILD_WATCH_PREFIX, readWildWatch, wildCentreAt } from '../../lib/wildWells/watch'
import { wildCode } from '../../lib/wildWells/wellCode'

const NOW = T0_MS + 555_000_000_000
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 5))

/** Two real wells of this name, side by side: one watched now, one whose region a draft-era watch names. */
function twoWells(): [WildWell, WildWell] {
  const n = BigInt(TIERS[0].n)
  const out: WildWell[] = []
  for (let i = 0; i < 40000 && out.length < 2; i++) {
    const w = wellOf(0, (300_000n + BigInt(i)) << n, 77n << n, (400_000n + BigInt(i % 7)) << n, 0)
    if (w && !w.pair) out.push(w)
  }
  return [out[0], out[1]]
}
const [kept, old] = twoWells()
const me = (): string => useCyberspace.getState().identity.pubkey
const was = { cursor: useCyberspace.getState().cursor, plane: useCyberspace.getState().plane }
const classed = (m: { all: () => Host[] }, cls: string): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(' ').includes(cls))
const stored = () => readWildWatch(localStorage.getItem(WILD_WATCH_PREFIX + me()))

/** A mixed list: one watch from before 2.66.0 (no name), one made under the name. */
function mixedList(): void {
  const record = { v: 1 as const, watched: { [old.id]: { at: NOW - 86_400_000, block: 929_000 }, [kept.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } }
  useWildWatch.setState({ owner: me(), record })
  localStorage.setItem(WILD_WATCH_PREFIX + me(), JSON.stringify(record))
}

beforeEach(() => {
  published.n = 0
  setWildWellsSwitchForTest(true)
  setWildClockForTest(() => NOW)
  useTutorial.setState({ active: false })
  localStorage.clear()
  useCyberspace.setState({ cursor: wildCentreAt(kept, NOW), plane: kept.plane })
  useWildWells.setState({ wells: [kept, old] })
})
afterEach(() => {
  useWildWatch.setState({ owner: '', record: { v: 1, watched: {} } })
  useWildWells.setState({ wells: [] })
  useCyberspace.setState({ cursor: was.cursor, plane: was.plane })
  setWildWellsSwitchForTest(null)
  setWildClockForTest(null)
})

describe('the CODEX\'s WELLS after the update', () => {
  it('a mixed list: the V1 watch in WATCHING, the old one once under MOVED, never read as the well its region holds now', async () => {
    mixedList()
    const m = await mount(createElement(CodexWells), { strict: true })
    await settle()
    const watching = classed(m, 'codexwatch__row--well').filter((h) => h.props['data-well'] !== undefined)
    expect(watching.map((h) => h.props['data-well'])).toEqual([kept.id])
    const moved = classed(m, 'codexwatch__row--moved')
    expect(moved.map((h) => h.props['data-moved'])).toEqual([old.id])
    const words = textOf(moved[0])
    expect(words).toContain(MOVED_WORDS)
    expect(words).toContain(wildCode(old.id))
    expect(words).toContain('Since')
    // Nothing of the well its region holds now: no pull, no orbit, no distance, no buttons.
    for (const fact of ['Pull', 'Orbit', 'Speed', 'Distance', 'Home', 'Drifted']) expect(words).not.toContain(fact)
    expect(m.all().filter((h) => h.type === 'button' && moved.some((row) => contains(row, h)))).toEqual([])
    expect(m.says('MOVED')).toBe(true)
    await m.unmount()
  })

  it('taken off as it is shown, saved for every device: the next time the CODEX opens it is gone, the V1 watch stays', async () => {
    mixedList()
    const m = await mount(createElement(CodexWells))
    await settle()
    const now = useWildWatch.getState().record
    expect(Object.keys(now.watched)).toEqual([kept.id])
    expect(now.off?.[old.id]).toBeGreaterThanOrEqual(NOW - 86_400_000)
    expect(Object.keys(stored().watched)).toEqual([kept.id])
    expect(stored().off?.[old.id]).toBe(now.off?.[old.id])
    // Still listed while this CODEX stays open.
    expect(classed(m, 'codexwatch__row--moved')).toHaveLength(1)
    await m.unmount()
    const again = await mount(createElement(CodexWells))
    await settle()
    expect(classed(again, 'codexwatch__row--moved')).toHaveLength(0)
    expect(again.says('MOVED')).toBe(false)
    expect(classed(again, 'codexwatch__row--well').map((h) => h.props['data-well'])).toEqual([kept.id])
    await again.unmount()
    expect(published.n).toBe(0)
  })

  it('a list of V1 watches only: no MOVED, nothing taken off', async () => {
    const record = { v: 1 as const, watched: { [kept.id]: { at: NOW - 60_000, block: 930_000, name: 'v1' as const } } }
    useWildWatch.setState({ owner: me(), record })
    localStorage.setItem(WILD_WATCH_PREFIX + me(), JSON.stringify(record))
    const m = await mount(createElement(CodexWells))
    await settle()
    expect(m.says('MOVED')).toBe(false)
    expect(useWildWatch.getState().record).toEqual(record)
    expect(stored()).toEqual(record)
    await m.unmount()
  })
})

function contains(root: Host, h: Host): boolean {
  if (root === h) return true
  return root.children.some((c) => typeof c !== 'string' && contains(c, h))
}
