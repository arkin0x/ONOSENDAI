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
import { CORE_BLOCK, wellKey, type Well } from '../../lib/gravityWell/wellRules'
import { COMPILER_ID } from '../../lib/terrain/terrainDb'
import { mount, textOf } from '../../test/elementRoot'
import { WellPlaceCard } from '../../hud/WellPlaceCard'
import { AuroraChip } from '../../hud/AuroraChip'
import { setStatusPanel } from '../../hud/statusPanels'
import { useWellPull } from '../wellPull'
import { useTutorial } from '../useTutorial'
import { useProfiles } from '../useProfiles'
import { useCyberspace } from '../useCyberspace'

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

describe('the red triangle while a well pulls you (owner, 2026-12-20: "I want a pulsing red warning on the gravity well chip when you are being pulled toward a gravity well")', () => {
  // Yours: another's row has a switch that needs a page (radix), and the mark beside a well is the same one.
  const me = useCyberspace.getState().identity.pubkey
  const one = (id: string, cores: number): Well => ({ owner: me, id, at: { ...AIM.at, x: AIM.at.x + BigInt(cores) }, plane: 0, cores, strength: '1', placed: 1, createdAt: 1, out: false })
  const wells = [one('a', 1), one('b', 2), one('c', 4)]
  const marks = (m: { all: () => Array<{ type: string; props: Record<string, unknown> }> }, cls: string): number => m.all().filter((h) => h.type === 'svg' && String(h.props.className).includes('pullmark') && String(h.props.className).includes(cls)).length
  const pull = (by: Well[], warn = true, on = true): void => { const keys = new Set(by.map(wellKey)); useWellPull.setState({ wells: keys, warned: warn ? keys : new Set(), on }) }
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 5))
  // Names and pictures are the profiles' own, and would ask a relay.
  const ask = useProfiles.getState().request
  beforeEach(() => { useProfiles.setState({ request: () => {} }); useTutorial.setState({ active: false }); useGravityWells.setState({ owners: [{ owner: me, wells }], off: new Set() }) })
  afterEach(() => { useProfiles.setState({ request: ask }); setStatusPanel('auroras', false); useGravityWells.setState({ owners: [] }); pull([]) })

  it('on the chip while any well pulls you, and gone when none does; the chip says so to a screen reader', async () => {
    const m = await mount(createElement(AuroraChip))
    const chip = (): string => String(m.all().find((h) => String(h.props.className).includes('statchip--aurora '))?.props['aria-label'])
    expect([marks(m, 'statchip__pull'), chip().includes('being pulled')]).toEqual([0, false])
    // Its room is in the chip while a well is counted, nothing pulling: the same slot lit when one does, so whether the
    // chip fits the row never changes as a pull starts.
    const slot = (): string[] => m.all().filter((h) => String(h.props.className ?? '').split(' ')[0] === 'statchip__pullslot').map((h) => String(h.props.className))
    expect(slot()).toEqual(['statchip__pullslot'])
    pull([wells[1]]); await settle()
    expect([marks(m, 'statchip__pull'), chip().includes('being pulled')]).toEqual([1, true])
    expect(slot()).toEqual(['statchip__pullslot is-on'])
    // Counted with nothing warned (a moment the store never holds now: wellPull.ts lights every well that pulls): no triangle.
    pull([wells[1]], false); await settle()
    expect([marks(m, 'statchip__pull'), chip().includes('being pulled')]).toEqual([0, false])
    pull([]); await settle()
    expect(marks(m, 'statchip__pull')).toBe(0)
    await m.unmount()
  })

  it('each placed well says its EFFECT, how far its pull reaches, in its facts line: yours and another\'s alike', async () => {
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    // The pull's own radius (wellRules radiusOf: 32 gibsons a core), spelled out as the rest of the row is.
    const effects = m.all().filter((h) => h.props.className === 'welllist__effect-value').map((h) => textOf(h))
    expect(effects).toEqual(['32 GIBSONS', '64 GIBSONS', '128 GIBSONS'])
    // Each with its code first, from the id of the event that placed it (lib/wildWells/wellCode.ts).
    expect(m.all().filter((h) => String(h.props.className ?? '').includes('welllist__code')).map((h) => textOf(h))).toEqual(['A000', 'B000', 'C000'])
    await m.unmount()
    // Another's row (whose switch needs a page to mount) says it the same way, after its strength.
    const src = readFileSync(new URL('../../hud/AuroraChip.tsx', import.meta.url), 'utf8')
    expect(src).toMatch(/<span className="welllist__facts">\s*<span className="welllist__size"><span className="wellcode welllist__code">\{placedCode\(w\.id\)\}<\/span>\{w\.cores === 1 \? '1 CORE' : `\$\{w\.cores\} CORES`\}<\/span>\s*<PlacedEffect cores=\{w\.cores\} \/>\s*<\/span>\s*<span className="welllist__wellacts">/)
    expect(src).toMatch(/<PullShown s=\{w\.strength\} \/>\s*<PlacedEffect cores=\{w\.cores\} \/>/)
    expect(src).toMatch(/<span className="welllist__facts">\s*<span className="welllist__size">[^\n]*\n\s*<PullShown s=\{w\.strength\} \/>\s*<PlacedEffect cores=\{w\.cores\} \/>\s*<\/span>/)
  })

  it('a dim dot between each two facts on a line, EFFECT\'s too, and none leading a line where the facts break', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    // Each fact after the first has a dot hung in the gap before it...
    expect(css).toMatch(/\.welllist__facts \{ --facts-sep: (\d+)px; flex: 1 1 0; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px var\(--facts-sep\); overflow-x: clip; \}/)
    expect(css).toMatch(/\.welllist__facts > \* \+ \*::before \{ content: '\\00b7'; position: absolute; top: 50%; left: calc\(var\(--facts-sep\) \/ -2\);/)
    // ...so a fact that starts a line has its dot outside the run, clipped, and no fact brings a dot of its own.
    expect(css).not.toMatch(/\.welllist__effect::before/)
    expect(css).not.toMatch(/\.welllist__size::before/)
  })

  it('in the open chip, beside each well that pulls you and no other, in a place every well keeps', async () => {
    const m = await mount(createElement(AuroraChip))
    setStatusPanel('auroras', true); await settle()
    const places = () => m.all().filter((h) => h.props.className === 'welllist__pull')
    expect(places().map((h) => h.children.length)).toEqual([0, 0, 0])
    pull([wells[0], wells[2]]); await settle()
    expect(places().map((h) => h.children.length)).toEqual([1, 0, 1])
    expect(places().map((h) => h.props['aria-label'])).toEqual(['Pulling you', undefined, 'Pulling you'])
    await m.unmount()
  })

  it('the chip counts only the wells that reach you now, and keeps the room of the number while there could be one', async () => {
    const m = await mount(createElement(AuroraChip))
    const plus = (): { text: string; hidden: boolean } => {
      const h = m.all().find((x) => String(x.props.className ?? '').split(' ')[0] === 'statchip__plus')!
      return { text: textOf(h), hidden: (h.props.style as { visibility?: string } | undefined)?.visibility === 'hidden' }
    }
    // Three wells in the room: none reaches, one, two, all three.
    expect(plus().hidden).toBe(true)
    for (const [n, text, hidden] of [[1, '+1', true], [2, '+1', false], [3, '+2', false], [0, '+1', true]] as const) {
      pull(wells.slice(0, n)); await settle()
      expect(plus()).toEqual({ text, hidden })
    }
    // Gravity off (owner, 2026-12-27): the triangle is an outline for the wells that would pull you, and the number counts
    // only wells that pull you, as it always has: none, so turning gravity off or on never changes it.
    pull(wells, true, false); await settle()
    expect([plus(), marks(m, 'statchip__pull')]).toEqual([{ text: '+1', hidden: true }, 1])
    pull(wells, true, true); await settle()
    expect(plus()).toEqual({ text: '+2', hidden: false })
    // One well set to 2X, or picked up: as it was it still pulls while it eases out, and is not counted a second time.
    const strong: Well = { ...wells[0], strength: '2' }
    useGravityWells.setState({ owners: [{ owner: me, wells: [strong, wells[1], wells[2]] }] })
    pull([wells[0], strong]); await settle()
    expect([plus().hidden, marks(m, 'statchip__pull')]).toEqual([true, 1])
    useGravityWells.setState({ owners: [{ owner: me, wells: [wells[1], wells[2]] }] })
    pull([wells[0], wells[1]]); await settle()
    expect([plus().hidden, marks(m, 'statchip__pull')]).toEqual([true, 1])
    await m.unmount()
  })

  it('the chip grows to hold it, after the marks and the count, and it is still under reduced motion (owner, 2026-12-27: "sized appropriately")', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.statchip__pullslot \{ display: none; flex: none; width: 18px;/)
    expect(css).toMatch(/\.statchip__pullslot\.is-on, \.statchip-wrap--measure \.statchip__pullslot \{ display: inline-flex; \}/)
    expect(css).not.toMatch(/\.statchip__pull \{[^}]*position: absolute/)
    expect(css).not.toContain('statchip__plus--under')
    const chip = readFileSync(new URL('../../hud/AuroraChip.tsx', import.meta.url), 'utf8')
    expect(chip.indexOf('className="statchip__plus"')).toBeGreaterThan(chip.indexOf('<CircleLetterG size={14}'))
    expect(chip.indexOf('<PullTriangle on={pullOn} size={18} chip />')).toBeGreaterThan(chip.indexOf('className="statchip__plus"'))
    // Whether it fits the row is measured with the triangle's room in, so pulling never takes the chip off the row.
    expect(chip).toContain("el.classList.add('statchip-wrap--measure')")
    expect(chip).toContain('}, [shown, active.length, wellCount > 0 || pulled])')
    // The row's last chip: growing moves nothing after it.
    const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8')
    expect(app).toContain('<AuroraChip /></>}')
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.pullmark \{ animation: none; \} \}/)
  })
})
