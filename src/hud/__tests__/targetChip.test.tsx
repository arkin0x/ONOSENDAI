/**
 * targetChip.test.tsx - the HUD target's chip (owner, 2026-12-28: "if you have a target set, we need a small chip in the
 * hud that simply lets you cancel your target. it should have the orange target icon. tap it to cancel your target"):
 * - nothing at all with no target;
 * - there, with TARGET's own icon, for a saved chunk's, a saved place's, a placed well's and a wild well's target;
 * - a tap takes the target off: the marker goes, a lit TARGET goes dark, and a chunk's beacon stays;
 * - on the fold arrow's row, after the arrow, on the arrow's plate.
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
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => { published.n++; return { ok: true } }),
  publish: vi.fn(async () => { published.n++; return { ok: true } }),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { readFileSync } from 'node:fs'
import { createElement, Fragment } from 'react'
import { mount, type Host, type Mounted } from '../../test/elementRoot'
import { mountHook } from '../../test/hookRoot'
import { TargetChip } from '../TargetChip'
import { AuroraChip } from '../AuroraChip'
import { setStatusPanel } from '../statusPanels'
import { useTargets } from '../../hooks/useTargets'
import { STARRED_CHUNK_TARGET, STARRED_PLACE_TARGET, WELL_TARGET } from '../../lib/targets'
import { STAR_GOLD } from '../../lib/terrain/starredChunk'
import { chunkKey } from '../../lib/terrain/coords'
import { placeKey, type StarredPlace } from '../../lib/starred'
import { placedCode, wildCode } from '../../lib/wildWells/wellCode'
import { TIERS, wellOf, type WildWell } from '../../lib/wildWells/wildWells'
import { setWildWellsSwitchForTest } from '../../lib/wildWells/switch'
import { placementKey, type Well } from '../../lib/gravityWell/wellRules'
import { clearHudTarget, setHudTarget, setPlaceTarget, setWaypoint, setWellTarget, useStarredChunks } from '../../store/starredChunks'
import { useStarred } from '../../store/useStarred'
import { useCyberspace } from '../../store/useCyberspace'
import { useGravityWells } from '../../store/useGravityWells'
import { useProfiles } from '../../store/useProfiles'
import { useTutorial } from '../../store/useTutorial'

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 5))
const under = (h: Host): Host[] => [h, ...h.children.flatMap((c) => (typeof c === 'string' ? [] : under(c)))]
const chip = (m: Mounted): Host | undefined => m.all().find((h) => h.type === 'button' && String(h.props.className) === 'targetchip')
const tapChip = async (m: Mounted): Promise<void> => { (chip(m)!.props.onClick as () => void)(); await settle() }
const ask = useProfiles.getState().request
const was = { anchorPlane: useCyberspace.getState().anchorPlane }

/** A small wild well, alone (no pair). */
function aWildWell(): WildWell {
  const n = BigInt(TIERS[0].n)
  for (let i = 0; i < 40000; i++) {
    const w = wellOf(0, (300_000n + BigInt(i)) << n, 77n << n, (400_000n + BigInt(i % 7)) << n, 0)
    if (w && !w.pair) return w
  }
  throw new Error('no well')
}

const CHUNK = chunkKey({ plane: 0, x: 1n << 40n, y: 1n << 40n, z: 1n << 40n })
const PLACE: StarredPlace = { input: '1000, 2000, 3000', label: 'A PLACE', nickname: 'Harbour', plane: 0, at: 1 }
const placed = (): Well => ({ owner: useCyberspace.getState().identity.pubkey, id: 'cd34'.padEnd(64, '0'), at: { x: 1n << 70n, y: 1n << 60n, z: 1n << 72n }, plane: 0, cores: 4, strength: '1', placed: 1, createdAt: 1, out: false })

beforeEach(() => {
  published.n = 0
  setWildWellsSwitchForTest(true)
  useProfiles.setState({ request: () => {} })
  useTutorial.setState({ active: false })
  useCyberspace.setState({ anchorPlane: 0 })
  useGravityWells.setState({ owners: [], off: new Set() })
  useStarred.setState({ places: [PLACE], removed: null })
  useStarredChunks.setState({ entries: [{ c: CHUNK, a: 1, t: 1, n: 'Quarry' }], keys: new Set([CHUNK]), guide: null, place: null, well: null })
})
afterEach(() => {
  setStatusPanel('auroras', false)
  useGravityWells.setState({ owners: [], room: null })
  useStarred.setState({ places: [], removed: null })
  useStarredChunks.setState({ entries: [], keys: new Set(), guide: null, place: null, well: null })
  useCyberspace.setState({ anchorPlane: was.anchorPlane })
  useProfiles.setState({ request: ask })
  setWildWellsSwitchForTest(null)
})

describe('the HUD target\'s chip', () => {
  it('draws nothing at all with no target set, nor with only a chunk\'s beacon on', async () => {
    const m = await mount(createElement(TargetChip))
    expect(m.all()).toHaveLength(0)
    setWaypoint(CHUNK, true); await settle()
    expect(m.all()).toHaveLength(0)
    // A place no longer saved has no marker, so no chip either.
    useStarred.setState({ places: [] })
    useStarredChunks.setState({ place: placeKey(PLACE) }); await settle()
    expect(m.all()).toHaveLength(0)
    await m.unmount()
  })

  const kinds: Array<[string, () => void, string, string]> = [
    ['a saved chunk', () => setHudTarget(CHUNK, true), STARRED_CHUNK_TARGET, 'Quarry'],
    ['a saved place', () => setPlaceTarget(placeKey(PLACE), true), STARRED_PLACE_TARGET, 'Harbour'],
    ['a placed well', () => { const w = placed(); setWellTarget({ kind: 'placed', id: placementKey(w), event: w.id, at: w.at, plane: 0 }, true) }, WELL_TARGET, `well ${placedCode(placed().id)}`],
    ['a wild well', () => { const w = aWildWell(); setWellTarget({ kind: 'wild', id: w.id, well: w }, true) }, WELL_TARGET, `wild well ${wildCode(aWildWell().id)}`],
  ]
  for (const [kind, set, id, name] of kinds) {
    it(`shows for ${kind}, with TARGET's icon and no words, and a tap takes the target off and its marker with it`, async () => {
      const m = await mount(createElement(TargetChip))
      const markers = mountHook(useTargets, undefined)
      expect(chip(m)).toBeUndefined()
      set(); await settle()
      const b = chip(m)!
      expect(b).toBeDefined()
      // TARGET's own icon (SAVED's TARGET, a well's TARGET), and nothing to read but its label for a screen reader.
      expect(under(b).some((h) => h.type === 'svg' && /\blucide-crosshair\b/.test(String(h.props.className)))).toBe(true)
      expect(under(b).filter((h) => h.type === '#text')).toHaveLength(0)
      expect(b.props['aria-label']).toBe(`Take the target off ${name}`)
      expect(markers.current().some((t) => t.id === id)).toBe(true)
      await tapChip(m)
      const s = useStarredChunks.getState()
      expect([s.guide?.hud ?? false, s.place, s.well]).toEqual([false, null, null])
      expect(chip(m)).toBeUndefined()
      expect(m.all()).toHaveLength(0)
      expect(markers.current().some((t) => t.id === id)).toBe(false)
      expect(published.n).toBe(0)
      await markers.unmount()
      await m.unmount()
    })
  }

  it('a lit TARGET goes dark when the chip is tapped (a well\'s, on the room chip)', async () => {
    const w = placed()
    useGravityWells.setState({ owners: [{ owner: w.owner, wells: [w] }] })
    const m = await mount(createElement(Fragment, null, createElement(AuroraChip), createElement(TargetChip)))
    setStatusPanel('auroras', true); await settle()
    await m.press('TARGET'); await settle()
    expect(m.buttons('TARGET')[0].props['aria-pressed']).toBe(true)
    expect(chip(m)).toBeDefined()
    await tapChip(m)
    expect(m.buttons('TARGET')[0].props['aria-pressed']).toBe(false)
    expect(String(m.buttons('TARGET')[0].props.className)).not.toContain('is-on')
    expect(chip(m)).toBeUndefined()
    await m.unmount()
  })

  it('a chunk\'s beacon stays when its target is taken off; nothing set, a tap changes nothing', async () => {
    setWaypoint(CHUNK, true)
    setHudTarget(CHUNK, true)
    clearHudTarget()
    expect(useStarredChunks.getState().guide).toEqual({ key: CHUNK, waypoint: true, hud: false })
    const before = useStarredChunks.getState()
    clearHudTarget()
    expect(useStarredChunks.getState()).toBe(before)
  })
})

describe('where it stands and how it looks', () => {
  const APP = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8')
  const CSS = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
  const rule = (sel: string): Record<string, string> => {
    const at = CSS.indexOf(`\n${sel} {`)
    expect(at, sel).toBeGreaterThanOrEqual(0)
    const body = CSS.slice(CSS.indexOf('{', at) + 1, CSS.indexOf('}', at))
    return Object.fromEntries(body.split(';').map((d) => d.replace(/\/\*[\s\S]*?\*\//g, '').trim()).filter(Boolean).map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]))
  }

  it('is the fold row\'s last chip, after the arrow, so its coming and going moves nothing; it folds with the chips', () => {
    const row = APP.slice(APP.indexOf('<div className="foldrow">'), APP.indexOf('</div>', APP.indexOf('<div className="foldrow">')))
    expect(row.indexOf('<TargetChip />')).toBeGreaterThan(row.indexOf('<ChipFold '))
    expect(row.slice(row.indexOf('<ChipFold '))).toContain("chipPhase !== 'hidden' && <TargetChip />")
    expect(APP.match(/<TargetChip \/>/g)).toHaveLength(1)
  })

  it('is the arrow\'s plate: its height, chamfer and touch width, the icon in TARGET\'s gold', () => {
    const t = rule('.targetchip'), fold = rule('.chipfold')
    expect(t.height).toBe(fold['--cf-h'])
    expect(t.width).toBe(fold['--cf-w'])
    expect(rule('.targetchip__plate')['--chamfer']).toBe(rule('.chipfold__plate')['--chamfer'])
    expect(t.color.toLowerCase()).toBe(STAR_GOLD.toLowerCase())
    const src = readFileSync(new URL('../TargetChip.tsx', import.meta.url), 'utf8')
    expect(src).toContain('targetchip__plate hudplate chamfered')
  })
})
