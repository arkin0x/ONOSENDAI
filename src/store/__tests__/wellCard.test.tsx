/**
 * wellCard.test.tsx - the gravity well's placing card (hud/WellPlaceCard.tsx) and the touch pad (review of #1345):
 * the card's aim and ghost go when TERRAIN goes, by every way out, and when the hand changes; the pad steps aside only
 * while the card is drawn; PLACE with the Compiler or Pod never opens the card for cores it was not asked to place.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

vi.hoisted(() => {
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

vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { createElement } from 'react'
import { setTerrainSession, useTerrain, type TerrainSession } from '../useTerrain'
import { cancelWellPlacing, useGravityWells } from '../useGravityWells'
import { leaveTerrain, switchMode } from '../padMode'
import { pressView } from '../viewToggle'
import { CORE_BLOCK } from '../../lib/gravityWell/wellRules'
import { COMPILER_ID } from '../../lib/terrain/terrainDb'
import { mount } from '../../test/elementRoot'
import { WellPlaceCard } from '../../hud/WellPlaceCard'

const AIM = { at: { x: 1n << 70n, y: 1n << 60n, z: 1n << 72n }, plane: 0 as const }
const placing = (): unknown => useGravityWells.getState().placing

/** TERRAIN on, Singularity cores in the chosen slot, and the card's aim set, as PLACE leaves them. */
function cardOpen(): void {
  const inv = useTerrain.getState().inventory
  useTerrain.setState({ active: true, inventory: { ...inv, hotbar: [CORE_BLOCK, 8, ...inv.hotbar.slice(2)], counts: { ...inv.counts, [CORE_BLOCK]: 3, 8: 5 }, slot: 0 } })
  useGravityWells.setState({ placing: AIM })
  expect(placing()).not.toBeNull()
}

beforeEach(() => {
  cancelWellPlacing()
  useGravityWells.setState({ cardShown: false })
})
afterEach(async () => {
  cancelWellPlacing()
  if (useTerrain.getState().active) await useTerrain.getState().exit()
})

describe('the card goes with TERRAIN, by every way out', () => {
  it('the mode button (padMode switchMode, toHop): TERRAIN exits, and the aim and ghost go', async () => {
    cardOpen()
    switchMode('hop')
    expect(useTerrain.getState().active).toBe(false)
    expect(placing()).toBeNull()
  })

  it('the way back (padMode leaveTerrain)', () => {
    cardOpen()
    leaveTerrain()
    expect(useTerrain.getState().active).toBe(false)
    expect(placing()).toBeNull()
  })

  it('VIEW from MAIN (viewToggle pressView)', () => {
    cardOpen()
    pressView()
    expect(useTerrain.getState().active).toBe(false)
    expect(placing()).toBeNull()
  })

  it('TERRAIN\'s own exit, whoever calls it (the TV leaving MAIN, an identity switch)', async () => {
    cardOpen()
    await useTerrain.getState().exit()
    expect(placing()).toBeNull()
  })
})

describe('the card goes when the hand changes', () => {
  it('another hotbar slot chosen', () => {
    cardOpen()
    useTerrain.getState().selectSlot(1)
    expect(placing()).toBeNull()
  })

  it('the cores gone from the hand', () => {
    cardOpen()
    const inv = useTerrain.getState().inventory
    useTerrain.setState({ inventory: { ...inv, hotbar: [8, 8, ...inv.hotbar.slice(2)] } })
    expect(placing()).toBeNull()
  })

  it('a change that leaves the cores in hand keeps it', () => {
    cardOpen()
    useTerrain.setState({ message: 'x' })
    expect(placing()).not.toBeNull()
  })
})

describe('the touch pad steps aside only while the card is drawn', () => {
  it('drawn: shown; shut or unmounted with its view: not shown', async () => {
    cardOpen()
    const m = await mount(createElement(WellPlaceCard))
    expect(useGravityWells.getState().cardShown).toBe(true)
    cancelWellPlacing()
    await new Promise((r) => setTimeout(r, 5))
    expect(useGravityWells.getState().cardShown).toBe(false)
    useGravityWells.setState({ placing: AIM })
    await new Promise((r) => setTimeout(r, 5))
    expect(useGravityWells.getState().cardShown).toBe(true)
    // The card's view gone with the aim still set (any way it might be): the pad comes back.
    await m.unmount()
    expect(useGravityWells.getState().cardShown).toBe(false)
  })

  it('App hides the pad on the card being drawn, not on an aim alone', () => {
    const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8')
    expect(app).toContain('const wellPlacing = useGravityWells((s) => s.cardShown)')
    expect(app).toContain('<div className="hudpad" hidden={modalUp || wellPlacing}>')
  })
})

describe('PLACE with the Compiler or the Pod in hand', () => {
  const say = vi.fn()
  let real: (m: string | null) => void
  beforeEach(() => {
    real = useTerrain.getState().say
    say.mockClear()
    const field = { world: { origin: { x: 0n, y: 0n, z: 0n }, blockCs: () => 0 }, plane: 0 } as unknown as TerrainSession
    setTerrainSession(field)
  })
  afterEach(() => { useTerrain.setState({ say: real }); setTerrainSession(null) })

  it('never opens the well card for cores that are only carried: cores are placed by choosing them', () => {
    const inv = useTerrain.getState().inventory
    useTerrain.setState({ say, inventory: { ...inv, hotbar: [COMPILER_ID, CORE_BLOCK, ...inv.hotbar.slice(2).map(() => 0)], counts: { [CORE_BLOCK]: 3 }, slot: 0 } })
    expect(useTerrain.getState().place(null, { cell: [0, 0, -3], eye: null })).toBe(false)
    expect(placing()).toBeNull()
    expect(say).toHaveBeenCalledWith('Nothing to place: mine a block.')
  })
})

describe('the card takes the pointer (owner, 2026-12-18: "i cant click on these button options for the gravity well")', () => {
  /** A rule's own declarations, from the first block opened by exactly `selector {`. */
  const rule = (css: string, selector: string): string => {
    const at = css.indexOf(`\n${selector} {`)
    expect(at).toBeGreaterThanOrEqual(0)
    return css.slice(at, css.indexOf('}', at))
  }
  it('inside TERRAIN\'s view, which lets the pointer through to the scene, the card takes it back for its buttons', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    // Why it must: the view it lives in (terrain/TerrainView.tsx) passes the pointer through, and children inherit it.
    expect(rule(css, '.terrainview')).toMatch(/pointer-events:\s*none/)
    expect(readFileSync(new URL('../../terrain/TerrainView.tsx', import.meta.url), 'utf8')).toContain('<WellPlaceCard />')
    expect(rule(css, '.wellplace')).toMatch(/pointer-events:\s*auto/)
  })
})

describe('the well\'s icon: lucide\'s circle-letter-g (owner, 2026-12-18), the Aurora keeps Sparkles', () => {
  it('heads the placing card', async () => {
    cardOpen()
    const m = await mount(createElement(WellPlaceCard))
    const title = m.all().find((h) => h.props.className === 'wellplace__title')
    const svg = title?.children.find((c) => typeof c !== 'string' && c.type === 'svg')
    expect(svg && typeof svg !== 'string' && svg.props.className).toBe('lucide lucide-circle-letter-g')
    const p = (svg as { props: Record<string, unknown> }).props
    expect(p.strokeWidth).toBe(2.25)
    expect(p.width).toBe(14)
    expect(p.stroke).toBe('currentColor')
    expect(p['aria-hidden']).toBe(true)
    expect(m.all().some((h) => h.type === 'circle' && h.props.r === '10')).toBe(true)
    await m.unmount()
    cancelWellPlacing()
  })

  it('marks the room chip while a well is here, Sparkles only while an Aurora is', () => {
    const chip = readFileSync(new URL('../../hud/AuroraChip.tsx', import.meta.url), 'utf8')
    expect(chip).toContain('{active.length > 0 && <span className={`aurora-mark${glowing ? \'\' : \' is-still\'}`}><Sparkles')
    expect(chip).toContain('{wellCount > 0 && <span className={`aurora-mark well-mark${wellsOn > 0 ? \'\' : \' is-still\'}`}><CircleLetterG')
  })
})
