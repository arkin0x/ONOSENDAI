/**
 * speakeasyChip.test.tsx: SPEAKEASY MODE's first step (owner, 2026-12-12;
 * decisions ruled 12-12). The red door chip (hud/SpeakeasyChip.tsx), its list
 * and the active speakeasy (store/speakeasyMode.ts).
 *
 * - Inside two overlapping speakeasies, both are listed, longest region first.
 * - A row enters that speakeasy; another row switches to it (one at a time);
 *   EXIT returns to normal cyberspace.
 * - Leaving the region while one is active returns to normal cyberspace on
 *   its own (decision 1), as going LOCAL does.
 * - Outside every speakeasy, no chip.
 * - Inside is where the relay places your published chain, not your head
 *   (hooks/useRelayPlacement.ts): a chain the relay stopped outside, head
 *   inside (the owner's real chain, a hop above the relay's ceiling), gets no
 *   door; a chain frozen inside, head moved out, does. Moved here from the
 *   Position panel's speakeasy line's tests (decision 4).
 * - Only a published place is ever asked about, only while LIVE.
 * The discovery fetch is a stub, and the 5.13 list is the real one behind a
 * gate a test can hold shut or fail: nothing goes out.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis

// The 5.13 list: the real one, behind a gate a test can hold shut or fail.
const v1 = vi.hoisted(() => ({ gate: Promise.resolve() as Promise<void>, fail: false }))
vi.mock('../../lib/v1HopList', () => ({
  loadV1HopList: async () => {
    await v1.gate
    if (v1.fail) throw new Error('chunk failed to load')
    return (await import('../../../node_modules/cyberspace-core/dist/grandfathered_v1_hops.js')).GRANDFATHERED_V1_HOPS
  },
}))

import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { createSpeakeasyLookup, speakeasySize, type Speakeasy } from '../../lib/speakeasy'
import { SpeakeasyChip, SpeakeasyWatch, speakeasyRows } from '../SpeakeasyChip'
import { activeSpeakeasy, enterSpeakeasy, exitSpeakeasy, setSpeakeasyHere, useSpeakeasyMode } from '../../store/speakeasyMode'
import { useStatusPanel } from '../statusPanels'
import { useCyberspace } from '../../store/useCyberspace'
import { buildChain, type NostrEvent } from '../../lib/events'
import { relayPlacement } from '../../lib/relayPlacement'
import { relayPlacementOf, resetChainStops } from '../../lib/chainStop'
import owner from '../../lib/__tests__/vectors/owner-chain-e8ed3798-through-2026-09-04.json'

const BASE = 'https://relay.onosendai.tech'
const BIG = '0fe6'
const SMALL = '0fe6b3deeb67e952f852e8c1df15'
const HEAD = SMALL + 'a'.repeat(36)
/** Inside BIG, outside SMALL. */
const IN_BIG_ONLY = BIG + '1'.repeat(60)
/** Outside both. */
const AWAY = 'f'.repeat(64)
const NAMED: Speakeasy = { region: SMALL, name: 'backroom', url: `wss://relay.onosendai.tech/C/${SMALL}`, created_at: 1762300000 }
const PLAIN: Speakeasy = { region: BIG, name: null, url: `wss://relay.onosendai.tech/C/${BIG}`, created_at: 1762300000 }

const byClass = (m: Mounted, cls: string): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(' ').includes(cls))
const tick = (ms = 5): Promise<void> => new Promise((r) => setTimeout(r, ms))

type Row = { id: string; coordHex: string } & Record<string, unknown>

/** A chain as the store gives it, LIVE or not, with what the relays took. */
function setChain(actions: Row[], published: Record<string, string>, live = true): void {
  useCyberspace.setState({ live, published, events: actions as unknown as NostrEvent[], actions: (() => actions) as never } as never)
}
/** Every action of `actions` on the relays. */
const allOk = (actions: Row[]): Record<string, string> => Object.fromEntries(actions.map((a) => [a.id, 'ok']))

/** Your chain, LIVE or not: spawn and a move on the relays at `at`, then (when given) a move not yet sent, at `unsent`. */
function chainAt(at: string, unsent?: string, live = true): void {
  const actions = [{ id: 'spawn', coordHex: at }, { id: 'hop', coordHex: at }, ...(unsent ? [{ id: 'unsent', coordHex: unsent }] : [])]
  setChain(actions, { spawn: 'ok', hop: 'ok', ...(unsent ? { unsent: 'sending' } : {}) }, live)
}

/** A discovery stub answering for each coordinate the speakeasies whose region it starts with, as the relay does. */
function relay(all: Speakeasy[]): { fetchFn: typeof fetch; asked: string[] } {
  const asked: string[] = []
  const fetchFn = (async (input: string) => {
    const coord = new URL(String(input)).searchParams.get('coord') ?? ''
    asked.push(coord)
    const speakeasies = all.filter((s) => coord.startsWith(s.region))
    return new Response(JSON.stringify({ speakeasies }), { status: 200 })
  }) as unknown as typeof fetch
  return { fetchFn, asked }
}

beforeEach(() => {
  resetChainStops()
  v1.gate = Promise.resolve()
  v1.fail = false
  useSpeakeasyMode.setState({ place: null, here: [], active: null })
  useStatusPanel.setState({ open: null })
})

describe('which speakeasies hold where the relay places you (SpeakeasyWatch)', () => {
  it('lists overlapping speakeasies, longest region first, asking about the published head only', async () => {
    chainAt(HEAD, AWAY)
    const { fetchFn, asked } = relay([PLAIN, NAMED])
    const lookup = createSpeakeasyLookup({ fetchFn, base: BASE, debounceMs: 1 })
    const m = await mount(<SpeakeasyWatch lookup={lookup} />)
    await tick(20)
    expect(useSpeakeasyMode.getState().here.map((s) => s.region)).toEqual([SMALL, BIG])
    expect(useSpeakeasyMode.getState().place).toBe(HEAD)
    // The move still on this device is never sent anywhere.
    expect(asked).toEqual([HEAD])
    await m.unmount()
  })

  it('while LOCAL asks nothing and lists nothing', async () => {
    chainAt(HEAD, undefined, false)
    const { fetchFn, asked } = relay([PLAIN, NAMED])
    const m = await mount(<SpeakeasyWatch lookup={createSpeakeasyLookup({ fetchFn, base: BASE, debounceMs: 1 })} />)
    await tick(20)
    expect(asked).toEqual([])
    expect(useSpeakeasyMode.getState().here).toEqual([])
    await m.unmount()
  })

  it('leaving the active one\'s region returns to normal cyberspace on its own; the other still holds you', async () => {
    chainAt(HEAD)
    const { fetchFn } = relay([PLAIN, NAMED])
    const m = await mount(<SpeakeasyWatch lookup={createSpeakeasyLookup({ fetchFn, base: BASE, debounceMs: 1 })} />)
    await tick(20)
    expect(enterSpeakeasy(NAMED)).toBe(true)
    expect(activeSpeakeasy()?.region).toBe(SMALL)
    // A hop out of the small region, still in the big one.
    chainAt(IN_BIG_ONLY)
    await tick(20)
    expect(activeSpeakeasy()).toBeNull()
    expect(useSpeakeasyMode.getState().here.map((s) => s.region)).toEqual([BIG])
    await m.unmount()
  })

  it('going LOCAL while one is active returns to normal cyberspace too', async () => {
    chainAt(HEAD)
    const { fetchFn } = relay([PLAIN])
    const m = await mount(<SpeakeasyWatch lookup={createSpeakeasyLookup({ fetchFn, base: BASE, debounceMs: 1 })} />)
    await tick(20)
    enterSpeakeasy(PLAIN)
    expect(activeSpeakeasy()?.region).toBe(BIG)
    chainAt(HEAD, undefined, false)
    await tick(20)
    expect(activeSpeakeasy()).toBeNull()
    expect(useSpeakeasyMode.getState().here).toEqual([])
    await m.unmount()
  })
})

describe('where the relay places you, not your head (a chain the relay stopped)', () => {
  const V2 = { mn: '0'.repeat(16), mp: 'ab' }
  const SEP_4 = Date.UTC(2026, 8, 4, 0, 22) / 1000

  /** The watch and the chip over `actions`, the relay listing `all`: what it asked about and whether the door shows. */
  async function look(all: Speakeasy[]): Promise<{ asked: string[]; door: boolean; m: Mounted; w: Mounted }> {
    const { fetchFn, asked } = relay(all)
    const w = await mount(<SpeakeasyWatch lookup={createSpeakeasyLookup({ fetchFn, base: BASE, debounceMs: 1 })} />)
    await tick(30)
    const m = await mount(<SpeakeasyChip />)
    return { asked, door: byClass(m, 'statchip--speakeasy').length === 1, m, w }
  }
  const done = async (r: { m: Mounted; w: Mounted }): Promise<void> => { await r.m.unmount(); await r.w.unmount() }

  // First in this block: once loaded, the list is kept for every later mount.
  it('while the 5.13 list loads, and when it fails: no door, nothing asked, never on a guess', async () => {
    let open = (): void => undefined
    v1.gate = new Promise<void>((r) => { open = r })
    const actions: Row[] = [{ id: 'spawn', type: 'spawn', coordHex: AWAY }, { id: 'oldhop', type: 'hop', coordHex: HEAD }]
    setChain(actions, allOk(actions))
    const r = await look([NAMED])
    expect(r.door).toBe(false)
    expect(r.asked).toEqual([])
    v1.fail = true
    open()
    await tick(30)
    expect(byClass(r.m, 'statchip--speakeasy')).toHaveLength(0)
    expect(r.asked).toEqual([])
    await done(r)
  })

  it('a valid chain with its head inside: the door', async () => {
    const actions: Row[] = [{ id: 'spawn', type: 'spawn', coordHex: AWAY }, { id: 'hop', type: 'hop', coordHex: HEAD, ...V2 }]
    setChain(actions, allOk(actions))
    const r = await look([NAMED])
    expect(r.door).toBe(true)
    expect(r.asked).toEqual([HEAD])
    await done(r)
  })

  it('a chain stopped outside (a version 1 sidestep), with its head inside: no door, and the head is never asked about', async () => {
    const actions: Row[] = [
      { id: 'spawn', type: 'spawn', coordHex: AWAY, createdAt: SEP_4 - 60 },
      { id: 'hop1', type: 'hop', coordHex: AWAY, createdAt: SEP_4, ...V2 },
      { id: 'v1side', type: 'sidestep', coordHex: AWAY, createdAt: SEP_4 + 60 },
      { id: 'hop2', type: 'hop', coordHex: HEAD, createdAt: SEP_4 + 120, ...V2 },
    ]
    setChain(actions, allOk(actions))
    const r = await look([NAMED])
    expect(r.door).toBe(false)
    expect(r.asked).toEqual([AWAY])
    // Nor can it be entered.
    expect(enterSpeakeasy(NAMED)).toBe(false)
    await done(r)
  })

  it('a hop above the relay ceiling (h24): placed before it, outside, so no door', async () => {
    const actions: Row[] = [
      { id: 'spawn', type: 'spawn', coordHex: AWAY, createdAt: SEP_4, position: { x: 0n, y: 0n, z: 0n }, plane: 0 },
      { id: 'tall', type: 'hop', coordHex: HEAD, createdAt: SEP_4 + 60, position: { x: 1n << 30n, y: 0n, z: 0n }, plane: 0, ...V2 },
    ]
    setChain(actions, allOk(actions))
    const r = await look([NAMED])
    expect(relayPlacementOf(actions as never, 2)?.stop?.kind).toBe('tall')
    expect(r.door).toBe(false)
    expect(r.asked).toEqual([AWAY])
    await done(r)
  })

  it('frozen inside a region, head moved out since: the relay still admits you there, so the door, and it can be entered', async () => {
    const actions: Row[] = [{ id: 'spawn', type: 'spawn', coordHex: HEAD }, { id: 'v1side', type: 'sidestep', coordHex: AWAY }]
    setChain(actions, allOk(actions))
    const r = await look([NAMED])
    expect(r.asked).toEqual([HEAD])
    expect(r.door).toBe(true)
    expect(enterSpeakeasy(NAMED)).toBe(true)
    expect(activeSpeakeasy()?.region).toBe(SMALL)
    await done(r)
  })

  it('a stop only in the part not yet on the relays: the door, and no unpublished place is ever asked about', async () => {
    const actions: Row[] = [{ id: 'spawn', type: 'spawn', coordHex: AWAY }, { id: 'hop', type: 'hop', coordHex: HEAD, ...V2 }, { id: 'v1side', type: 'sidestep', coordHex: AWAY.replace(/f$/, 'e') }]
    setChain(actions, { spawn: 'ok', hop: 'ok', v1side: 'sending' })
    const r = await look([NAMED])
    expect(r.door).toBe(true)
    expect(r.asked).toEqual([HEAD])
    await done(r)
  })

  it('a fork whose second branch never reached the relays: nothing, not a place on a guess', async () => {
    const actions: Row[] = [
      { id: 'spawn', type: 'spawn', coordHex: AWAY, breaks: 'a fork', fork: { previousId: 'spawn', branchIds: ['b1', 'b2'] } },
      { id: 'b1', type: 'hop', coordHex: HEAD, ...V2 },
    ]
    setChain(actions, { spawn: 'ok', b1: 'ok', b2: 'held' })
    const r = await look([NAMED])
    expect(r.door).toBe(false)
    expect(r.asked).toEqual([])
    await done(r)
  })

  it('stopped outside while one is active: back to normal cyberspace, quietly', async () => {
    const inside: Row[] = [{ id: 'spawn', type: 'spawn', coordHex: AWAY, createdAt: SEP_4 - 60 }, { id: 'hop1', type: 'hop', coordHex: HEAD, createdAt: SEP_4, ...V2 }]
    setChain(inside, allOk(inside))
    const r = await look([NAMED])
    expect(enterSpeakeasy(NAMED)).toBe(true)
    // A hop out, a rejected sidestep, then a hop back inside: the relay places you outside, where the hop out left you.
    const later: Row[] = [
      ...inside,
      { id: 'out', type: 'hop', coordHex: AWAY, createdAt: SEP_4 + 30, ...V2 },
      { id: 'v1side', type: 'sidestep', coordHex: AWAY, createdAt: SEP_4 + 60 },
      { id: 'hop2', type: 'hop', coordHex: HEAD, createdAt: SEP_4 + 120, ...V2 },
    ]
    setChain(later, allOk(later))
    await tick(30)
    expect(activeSpeakeasy()).toBeNull()
    expect(byClass(r.m, 'statchip--speakeasy')).toHaveLength(0)
    await done(r)
  })

  it("the owner's real chain: placed at 2026-09-04, so midwest, where his head stands now, shows no door", async () => {
    const MIDWEST: Speakeasy = { region: '56db6db6db6db6db6db6dbad', name: 'midwest', url: 'wss://relay.onosendai.tech/C/56db6db6db6db6db6db6dbad', created_at: 1762900000 }
    const chain = buildChain(owner as NostrEvent[], 'e8ed3798c6ffebffa08501ac39e271662bfd160f688f94c45d692d8767dd345a')
    // His head inside midwest, one more hop on the chain ONOSENDAI still lets him extend.
    const last = chain[chain.length - 1]
    const actions = [...chain, { ...last, id: 'into-midwest', coordHex: MIDWEST.region + '0'.repeat(40), previousId: last.id, ...V2 }] as unknown as Row[]
    setChain(actions, allOk(actions))
    const r = await look([MIDWEST])
    const placed = relayPlacement(actions as never, new Set((await import('../../../node_modules/cyberspace-core/dist/grandfathered_v1_hops.js')).GRANDFATHERED_V1_HOPS as Iterable<string>))
    expect(placed?.stop).not.toBeNull()
    expect(placed!.coordHex.startsWith(MIDWEST.region)).toBe(false)
    expect(r.asked).toEqual([placed!.coordHex])
    expect(r.door).toBe(false)
    expect(enterSpeakeasy(MIDWEST)).toBe(false)
    await done(r)
  })
})

describe('relayPlacementOf: the relay\'s placement, kept as the chain grows', () => {
  it('is relayPlacement\'s answer on every published length of the owner\'s chain, read row by row', async () => {
    const list = (await import('../../../node_modules/cyberspace-core/dist/grandfathered_v1_hops.js')).GRANDFATHERED_V1_HOPS as ReadonlySet<string>
    const { setV1HopListForTests } = await import('../../lib/chainStop')
    setV1HopListForTests(list)
    const all = buildChain(owner as NostrEvent[], 'e8ed3798c6ffebffa08501ac39e271662bfd160f688f94c45d692d8767dd345a')
    // The store's chain grows by appended rows, the same objects: each read only reads what was appended.
    const step = Math.max(1, Math.floor(all.length / 40))
    for (let n = 1; n <= all.length; n += step) {
      const chain = all.slice(0, n)
      for (const p of [n, Math.max(1, n - 3)]) {
        const want = relayPlacement(chain.slice(0, p), list)
        const got = relayPlacementOf(chain, p, 'test')
        expect(got?.coordHex, `length ${n}, published ${p}`).toBe(want?.coordHex)
        expect(got?.stop?.index ?? null, `length ${n}, published ${p}`).toBe(want?.stop?.index ?? null)
      }
    }
  })
})

describe('the active speakeasy (store/speakeasyMode.ts)', () => {
  it('enters, switches (one at a time) and exits; its relay is the /C/ address discovery lists', () => {
    setSpeakeasyHere(HEAD, [NAMED, PLAIN])
    expect(activeSpeakeasy()).toBeNull()
    expect(enterSpeakeasy(PLAIN)).toBe(true)
    expect(activeSpeakeasy()).toEqual({ region: BIG, name: null, relay: `wss://relay.onosendai.tech/C/${BIG}`, label: BIG })
    expect(enterSpeakeasy(NAMED)).toBe(true)
    expect(activeSpeakeasy()).toEqual({ region: SMALL, name: 'backroom', relay: `wss://relay.onosendai.tech/C/${SMALL}`, label: 'backroom' })
    exitSpeakeasy()
    expect(activeSpeakeasy()).toBeNull()
  })

  it('refuses one that does not hold your head', () => {
    setSpeakeasyHere(IN_BIG_ONLY, [PLAIN])
    expect(enterSpeakeasy(NAMED)).toBe(false)
    expect(activeSpeakeasy()).toBeNull()
  })

  it('a late or failed answer never throws you out while your head is still inside', () => {
    setSpeakeasyHere(HEAD, [NAMED])
    enterSpeakeasy(NAMED)
    setSpeakeasyHere(HEAD, [])
    expect(activeSpeakeasy()?.region).toBe(SMALL)
    // Still listed, so it can be seen and left.
    expect(speakeasyRows([], activeSpeakeasy()).map((s) => s.region)).toEqual([SMALL])
  })
})

describe('the red door chip', () => {
  it('is not drawn outside every speakeasy', async () => {
    setSpeakeasyHere(AWAY, [])
    const m = await mount(<SpeakeasyChip />)
    expect(m.all()).toHaveLength(0)
    await m.unmount()
  })

  it('shows inside; open, lists both overlapping speakeasies; a row enters, another switches, EXIT leaves', async () => {
    setSpeakeasyHere(HEAD, [NAMED, PLAIN])
    const m = await mount(<SpeakeasyChip />)
    const chip = byClass(m, 'statchip--speakeasy')[0]
    expect(chip).toBeTruthy()
    // Closed door, the innermost one's name and +1 for the other.
    expect(byClass(m, 'statchip--speakeasy')[0].props.className).not.toContain('is-active')
    expect(textOf(chip)).toBe('backroom+1')
    expect(byClass(m, 'speakeasylist')).toHaveLength(0)

    ;(chip.props.onClick as () => void)()
    await tick()
    expect(useStatusPanel.getState().open).toBe('speakeasy')
    let rows = byClass(m, 'speakeasylist__row')
    expect(rows).toHaveLength(2)
    expect(textOf(rows[0])).toContain('backroom')
    expect(textOf(rows[0])).toContain(speakeasySize(NAMED))
    expect(textOf(rows[1])).toContain(`C/${BIG}`)
    expect(textOf(rows[1])).toContain(speakeasySize(PLAIN))
    expect(m.says('EXIT')).toBe(false)

    // Enter the big one: marked, and the chip carries its name on an open door.
    ;(byClass(m, 'speakeasylist__pick')[1].props.onClick as () => void)()
    await tick()
    rows = byClass(m, 'speakeasylist__row')
    expect(rows[1].props.className).toContain('is-active')
    expect(rows[0].props.className).not.toContain('is-active')
    expect(byClass(m, 'statchip--speakeasy')[0].props.className).toContain('is-active')
    expect(textOf(byClass(m, 'statchip--speakeasy')[0])).toBe(BIG)
    expect(m.says('EXIT')).toBe(true)
    // One choice at a time, said as one: a radio group, the active one checked, the chip naming the list it opens.
    const radios = m.all().filter((h) => h.props.role === 'radio')
    expect(radios.map((r) => r.props['aria-checked'])).toEqual([false, true])
    expect(m.all().filter((h) => h.props.role === 'radiogroup')).toHaveLength(1)
    const listId = byClass(m, 'speakeasylist')[0].props.id
    expect(listId).toBeTruthy()
    expect(byClass(m, 'statchip--speakeasy')[0].props['aria-controls']).toBe(listId)

    // Switch to the named one: only it is marked.
    await m.press('backroom')
    rows = byClass(m, 'speakeasylist__row')
    expect(rows[0].props.className).toContain('is-active')
    expect(rows[1].props.className).not.toContain('is-active')
    expect(textOf(byClass(m, 'statchip--speakeasy')[0])).toBe('backroom')
    expect(activeSpeakeasy()?.relay).toBe(NAMED.url)

    // EXIT: normal cyberspace, the chip a closed door again.
    await m.press('EXIT')
    expect(activeSpeakeasy()).toBeNull()
    expect(byClass(m, 'statchip--speakeasy')[0].props.className).not.toContain('is-active')
    expect(textOf(byClass(m, 'statchip--speakeasy')[0])).toBe('backroom+1')
    expect(byClass(m, 'is-active')).toHaveLength(0)
    expect(m.says('EXIT')).toBe(false)
    await m.unmount()
  })

  it('goes, with its list, when you walk out of the last speakeasy; an active one ends quietly', async () => {
    setSpeakeasyHere(HEAD, [NAMED])
    enterSpeakeasy(NAMED)
    const m = await mount(<SpeakeasyChip />)
    ;(byClass(m, 'statchip--speakeasy')[0].props.onClick as () => void)()
    await tick()
    expect(byClass(m, 'speakeasylist')).toHaveLength(1)
    setSpeakeasyHere(AWAY, [])
    await tick()
    expect(activeSpeakeasy()).toBeNull()
    expect(m.all()).toHaveLength(0)
    expect(useStatusPanel.getState().open).toBeNull()
    await m.unmount()
  })
})
