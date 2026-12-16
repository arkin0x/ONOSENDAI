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
 * - Only the published head is ever asked about, only while LIVE.
 * The discovery fetch is a stub: nothing goes out.
 */
import { beforeEach, describe, expect, it } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis

import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { createSpeakeasyLookup, speakeasySize, type Speakeasy } from '../../lib/speakeasy'
import { SpeakeasyChip, SpeakeasyWatch, speakeasyRows } from '../SpeakeasyChip'
import { activeSpeakeasy, enterSpeakeasy, exitSpeakeasy, setSpeakeasyHere, useSpeakeasyMode } from '../../store/speakeasyMode'
import { useStatusPanel } from '../statusPanels'
import { useCyberspace } from '../../store/useCyberspace'
import type { NostrEvent } from '../../lib/events'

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

/** Your chain, LIVE or not: spawn and a move on the relays at `at`, then (when given) a move not yet sent, at `unsent`. */
function chainAt(at: string, unsent?: string, live = true): void {
  const actions = [{ id: 'spawn', coordHex: at }, { id: 'hop', coordHex: at }, ...(unsent ? [{ id: 'unsent', coordHex: unsent }] : [])]
  const published: Record<string, string> = { spawn: 'ok', hop: 'ok', ...(unsent ? { unsent: 'sending' } : {}) }
  useCyberspace.setState({ live, published, events: actions as unknown as NostrEvent[], actions: (() => actions) as never } as never)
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
  useSpeakeasyMode.setState({ head: null, here: [], active: null })
  useStatusPanel.setState({ open: null })
})

describe('which speakeasies hold your head (SpeakeasyWatch)', () => {
  it('lists overlapping speakeasies, longest region first, asking about the published head only', async () => {
    chainAt(HEAD, AWAY)
    const { fetchFn, asked } = relay([PLAIN, NAMED])
    const lookup = createSpeakeasyLookup({ fetchFn, base: BASE, debounceMs: 1 })
    const m = await mount(<SpeakeasyWatch lookup={lookup} />)
    await tick(20)
    expect(useSpeakeasyMode.getState().here.map((s) => s.region)).toEqual([SMALL, BIG])
    expect(useSpeakeasyMode.getState().head).toBe(HEAD)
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
    // Closed door, the count of two, no name yet.
    expect(byClass(m, 'statchip--speakeasy')[0].props.className).not.toContain('is-active')
    expect(textOf(chip)).toBe('2')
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
