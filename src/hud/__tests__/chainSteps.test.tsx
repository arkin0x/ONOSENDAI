/**
 * chainSteps.test.tsx: the CHAIN explorer's scrubber and the stack while one
 * chip is open (owner, 2026-12-05: "chain scrubber buttons are broken and
 * chain overlay is a whole row below the button. just hide all chips while
 * one chip is open").
 *
 * Each of the four steps really moves the explorer (spawn, back one,
 * forward one, head), by a press and by Enter or Space on it; each is a
 * lucide chevron with its key, disabled at its end; and the stylesheet keeps
 * them 44px plates that never shrink, the thumb inside the rail, a disabled
 * plate whole, the panel under its chip and the other chips hidden while it
 * is open, and the rest of the panel as v2 had it. The real boxes are measured in a browser by
 * scripts/chain-chip-probe.mjs.
 */
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, settled, textOf, type Host } from '../../test/elementRoot'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})
vi.mock('../../lib/workers', async (orig) => ({ ...(await orig() as object), postProof: () => {}, cancelProof: () => {} }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
vi.mock('../../hooks/useSocial', () => ({ useActionComments: () => ({ comments: [], loading: false, refresh: () => {} }) }))

import { ChainExplorer } from '../ChainExplorer'
import { useChainUi } from '../../store/useChainUi'
import { useCyberspace } from '../../store/useCyberspace'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { document?: unknown }).document ??= { visibilityState: 'visible', addEventListener: () => undefined, removeEventListener: () => undefined }

const realChain = useCyberspace.getState().focusChain
const SECTOR = '25200497907045552-36003453695486078-14837699276459992'
/** A chain of `n` actions, each standing somewhere of its own. */
const chainOf = (n: number): void => {
  const chain = Array.from({ length: n }, (_, i) => ({
    id: i.toString(16).padStart(64, '0'),
    pubkey: 'p'.repeat(64),
    type: i === 0 ? 'spawn' : 'hop',
    name: i === 0 ? 'SPAWN' : 'HOP',
    role: i === 0 ? 'spawn' : 'move',
    position: { x: BigInt(i), y: 2n, z: 3n },
    plane: 0,
    created_at: 1_700_000_000 + i,
    createdAt: 1_700_000_000 + i,
    coordHex: 'c'.repeat(64),
    sector: SECTOR,
    proofHash: 'a'.repeat(64),
    prevCoordHex: null,
  }))
  useCyberspace.setState({ focusChain: () => chain as unknown as ReturnType<typeof realChain>, focusStand: () => null, events: [] } as never)
}

afterEach(() => {
  useCyberspace.setState({ focusChain: realChain, events: [], spectate: null, exploreIndex: null, forkNotice: null })
  useChainUi.setState({ explorerOpen: false })
})

const cls = (h: Host): string[] => String(h.props.className ?? '').split(' ')
const stepOf = (all: Host[], label: string): Host => {
  const b = all.find((h) => h.type === 'button' && h.props['aria-label'] === label)
  if (!b) throw new Error(`no step ${label}`)
  return b
}
const pointer = { preventDefault: () => {}, stopPropagation: () => {}, pointerId: 1, clientX: 0, clientY: 0 }
/** A tap: down, then up at once (the single steps repeat while held: up stops them). */
async function tap(b: Host): Promise<void> {
  ;(b.props.onPointerDown as (e: unknown) => void)(pointer)
  ;(b.props.onPointerUp as (() => void) | undefined)?.()
  await settled()
}
/** Enter or Space on the focused button: the browser's click, with no pointer behind it. */
async function key(b: Host): Promise<void> {
  ;(b.props.onClick as (e: unknown) => void)({ detail: 0 })
  await settled()
}
const at = (): number | null => useCyberspace.getState().exploreIndex

const LABELS = ['Go to spawn', 'Back one action', 'Forward one action', 'Go to head']

describe('the four steps', () => {
  it('each moves the explorer: spawn, forward one, head, back one', async () => {
    chainOf(6)
    useChainUi.setState({ explorerOpen: true })
    const m = await mount(<ChainExplorer />)
    await tap(stepOf(m.all(), 'Go to spawn'))
    expect(at()).toBe(0)
    await tap(stepOf(m.all(), 'Forward one action'))
    expect(at()).toBe(1)
    await tap(stepOf(m.all(), 'Forward one action'))
    expect(at()).toBe(2)
    await tap(stepOf(m.all(), 'Go to head'))
    expect(at()).toBe(null)
    await tap(stepOf(m.all(), 'Back one action'))
    expect(at()).toBe(4)
    await tap(stepOf(m.all(), 'Back one action'))
    expect(at()).toBe(3)
    await m.unmount()
  })

  it('answer Enter and Space on the focused button, and a pointer only once', async () => {
    chainOf(6)
    useChainUi.setState({ explorerOpen: true })
    const m = await mount(<ChainExplorer />)
    await key(stepOf(m.all(), 'Go to spawn'))
    expect(at()).toBe(0)
    await key(stepOf(m.all(), 'Forward one action'))
    expect(at()).toBe(1)
    await key(stepOf(m.all(), 'Go to head'))
    expect(at()).toBe(null)
    await key(stepOf(m.all(), 'Back one action'))
    expect(at()).toBe(4)
    // A pointer's click comes after its press, which already moved: it is left alone.
    ;(stepOf(m.all(), 'Back one action').props.onClick as (e: unknown) => void)({ detail: 1 })
    await settled()
    expect(at()).toBe(4)
    await m.unmount()
  })

  it('are disabled at their end of the chain, and only there', async () => {
    chainOf(6)
    useChainUi.setState({ explorerOpen: true })
    const m = await mount(<ChainExplorer />)
    const off = (): boolean[] => LABELS.map((l) => !!stepOf(m.all(), l).props.disabled)
    expect(off()).toEqual([false, false, true, true])
    useCyberspace.getState().explore(0); await settled()
    expect(off()).toEqual([true, true, false, false])
    useCyberspace.getState().explore(2); await settled()
    expect(off()).toEqual([false, false, false, false])
    await m.unmount()
  })

  it('are 44px chamfered plates with a lucide chevron and their key, never a glyph that can wrap', async () => {
    chainOf(6)
    useChainUi.setState({ explorerOpen: true })
    const m = await mount(<ChainExplorer />)
    const keys = LABELS.map((l) => {
      const b = stepOf(m.all(), l)
      expect(cls(b)).toEqual(expect.arrayContaining(['explorer__step', 'chamfered']))
      expect(b.props.type).toBe('button')
      // A lucide icon (an svg), not a typed triangle.
      expect(b.children.some((c) => typeof c !== 'string' && c.type === 'svg')).toBe(true)
      expect(textOf(b)).not.toMatch(/[◀▶|]/)
      const k = b.children.find((c): c is Host => typeof c !== 'string' && cls(c).includes('explorer__stepkey'))!
      return [b.props['aria-keyshortcuts'], textOf(k)]
    })
    expect(keys).toEqual([['Home', 'HOME'], ['[', '['], [']', ']'], ['End', 'END']])
    // The rail sits between them, its thumb on an inset track.
    const row = m.all().find((h) => cls(h).includes('explorer__scrub'))!
    const order = row.children.filter((c): c is Host => typeof c !== 'string').map((c) => (c.props['aria-label'] ?? cls(c)[0]) as string)
    expect(order).toEqual(['Go to spawn', 'Back one action', 'Chain position', 'Forward one action', 'Go to head'])
    const rail = row.children.find((c): c is Host => typeof c !== 'string' && cls(c).includes('explorer__rail'))!
    expect(rail.children.some((c) => typeof c !== 'string' && cls(c).includes('explorer__track'))).toBe(true)
    await m.unmount()
  })
})

describe('the stylesheet', () => {
  const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
  const rule = (sel: string): string => {
    const i = css.lastIndexOf(`\n${sel} {`)
    if (i < 0) throw new Error(`no rule ${sel}`)
    return css.slice(i, css.indexOf('}', i))
  }

  it('keeps each step a 44px plate that never shrinks, the rail between them in its own column', () => {
    expect(rule('.explorer__step')).toMatch(/width: 44px;[\s\S]*height: 44px;/)
    expect(rule('.explorer__scrub')).toContain('grid-template-columns: 44px 44px minmax(0, 1fr) 44px 44px;')
    expect(rule('.explorer__scrub')).toContain("grid-template-areas: 'first back rail fwd last';")
    // Too narrow for a rail between them: the rail on its own line, over the four.
    expect(css).toContain("@container chainpanel (max-width: 295px) {")
    expect(css).toContain(".explorer__scrub { grid-template-areas: 'rail rail rail rail rail' 'first back . fwd last'; column-gap: 2px; row-gap: 2px; }")
    // On its own line the rail is short, so the panel grows by the steps' row alone.
    expect(css).toContain('  .explorer__scrub .explorer__rail { height: 30px; }')
    // After the base rail rule, or that rule's 44px wins at the same specificity (it did in the first cut of this).
    expect(css.indexOf('@container chainpanel (max-width: 295px) {')).toBeGreaterThan(css.lastIndexOf('\n.explorer__scrub .explorer__rail {'))
    expect(css.indexOf('@container chainpanel (max-width: 295px) {')).toBeGreaterThan(css.lastIndexOf('\n.explorer__scrub .explorer__mark {'))
  })

  it('keeps the thumb inside the rail, and a disabled step its plate', () => {
    expect(rule('.explorer__track')).toContain('left: 9px; right: 9px;')
    // Half the thumb (7px) inside the 9px inset: it never reaches past the rail's ends.
    expect(rule('.explorer__scrub .explorer__mark')).toContain('width: 14px; height: 14px; margin-left: -7px;')
    expect(rule('.explorer__step:disabled')).not.toContain('opacity')
    expect(rule('.explorer__step:disabled .explorer__stepicon')).toContain('opacity: 0.3')
    // The keys print with a mouse only.
    expect(rule('.explorer__stepkey')).toContain('display: none')
    expect(css).toMatch(/@media \(hover: hover\) and \(pointer: fine\) \{\n {2}\.explorer__stepkey \{ display: block;/)
  })

  it('lays the open explorer directly under its chip, one width whatever the action', () => {
    const body = rule('.explorer__chiprow ~ .explorer__body')
    expect(body).toContain('top: calc(var(--row-h, 44px) + 6px);')
    expect(body).toContain('--hudpanel-top: calc(var(--row-h, 44px) + 6px);')
    expect(body).toContain('width: min(380px,')
    expect(body).not.toContain('max-content')
  })

  it('leaves the rest of the panel as it was: COMMENTS, the meta line, RETURN and the fields', () => {
    expect(css).not.toContain('.explorer__chiprow ~ .explorer__body .explorer__comments')
    expect(css).not.toContain('.explorer__chiprow ~ .explorer__body .explorer__meta')
    expect(css).not.toContain('.explorer__chiprow ~ .explorer__body .explorer__return')
    expect(css).not.toContain('.explorer__chiprow ~ .explorer__body .explorer__detail')
  })

  it('hides every other chip while one is open, and keeps the open one and its panel', () => {
    expect(css).toContain('.instruments:has(.explorer__chiprow ~ .explorer__body, .presence--drop, .nowplaying__drop, .livechip__drop, .hudnotices__rest, .linescrub .explorer__body, .bits__grid) { visibility: hidden; }')
    for (const keep of [
      '.instruments:has(.explorer__chiprow ~ .explorer__body) :is(.explorer__toggle--compact, .explorer__chiprow ~ .explorer__body)',
      '.instruments:has(.presence--drop) :is(.statchip--presence, .presence--drop)',
      '.instruments:has(.nowplaying__drop) :is(.statchip--audio, .nowplaying__drop)',
      '.instruments:has(.livechip__drop) :is(.statchip--live, .livechip__drop)',
      '.instruments:has(.hudnotices__rest) .hudnotices',
      '.instruments:has(.linescrub .explorer__body) .linescrub',
      '.instruments:has(.bits__grid) .bits { visibility: visible; }',
    ]) expect(css).toContain(keep)
    // Hidden, not removed: nothing in the stack changes its box, so nothing moves as it opens or closes.
    expect(css).not.toMatch(/\.instruments:has\([^{]*\{ display: none/)
    // The tight row (InstrumentStack.tsx fitStatusRow) only gives up padding and gap: it never shows or hides a chip.
    expect(css).not.toMatch(/\.statusrow--tight[^{]*\{[^}]*(visibility|display)/)
  })
})
