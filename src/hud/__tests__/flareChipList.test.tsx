/**
 * flareChipList.test.tsx - the flare chip opened (hud/FlareChip.tsx; owner,
 * 2026-12-11: "I'd like the chip to open up and show each npub, their flare
 * kind/color, and a countdown timer. clicking on the npub avatar shows their
 * profile, and clicking anything else views them"), and each flare's time
 * left (lib/flare/flareClock.ts, hud/flare/FlareClock.tsx: "a small 10:00
 * countdown timer").
 *
 * - Two flares burning: the chip shows the newest's time left; tapped, it
 *   lists both, newest first, each with its colour and its time left.
 * - The face opens the profile; the rest of the row spectates the lighter
 *   (store/flareView.ts spectateFlare), the zoom left as it was.
 * - A row goes when its flare burns down; the chip and the list with the last.
 * - The countdown is worked from created_at, whenever it was heard.
 * No network: the spectation is a spy.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})
const spectated = vi.hoisted(() => ({ pubkeys: [] as string[] }))
vi.mock('../../lib/spectator', () => ({ spectate: vi.fn(async (pubkey: string) => { spectated.pubkeys.push(pubkey) }) }))

import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { FlareChip } from '../FlareChip'
import { useFlares } from '../../store/useFlares'
import { useCyberspace } from '../../store/useCyberspace'
import { useProfileView } from '../../store/useProfileView'
import { useStatusPanel } from '../statusPanels'
import { FLARE_LIFE_S, type Flare } from '../../lib/flare/flareEvent'
import { flareClock, mmss, secondsLeftOf } from '../../lib/flare/flareClock'
import { flareLook } from '../../lib/flare/flareLook'

;(globalThis as { window?: unknown }).window ??= globalThis

const ME = 'a'.repeat(64)
const B = 'b'.repeat(64)
const C = 'c'.repeat(64)
const at = { x: 1000n, y: 2000n, z: 3000n }

function flare(pubkey: string, createdAt: number, block: number): Flare {
  return { id: pubkey.slice(0, 1).repeat(64), pubkey, at, plane: 0, block, createdAt, expiresAt: createdAt + FLARE_LIFE_S, chainId: '0'.repeat(64) } as unknown as Flare
}

const byClass = (m: Mounted, cls: string): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(' ').includes(cls))

beforeEach(() => {
  spectated.pubkeys.length = 0
  useCyberspace.setState({ identity: { pubkey: ME, npub: '' }, scaleExp: 5 })
  useStatusPanel.setState({ open: null })
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); useFlares.setState({ live: [], own: null }) })

describe('a flare\'s time left', () => {
  it('is mm:ss from 10:00 down to 0:00, worked from created_at, not from when it was heard', () => {
    expect(mmss(600)).toBe('10:00')
    expect(mmss(59)).toBe('0:59')
    expect(mmss(0)).toBe('0:00')
    const created = 1_800_000_000
    // Heard 3 minutes late, or at once: the same reading at the same moment.
    expect(flareClock(created + FLARE_LIFE_S, (created + 180) * 1000)).toBe('7:00')
    expect(secondsLeftOf(created + FLARE_LIFE_S, (created + 599.2) * 1000)).toBe(1)
    expect(flareClock(created + FLARE_LIFE_S, (created + 700) * 1000)).toBe('0:00')
    // A clock running slow never reads more than ten minutes.
    expect(flareClock(created + FLARE_LIFE_S, (created - 30) * 1000)).toBe('10:00')
  })
})

describe('the flare chip, opened', () => {
  it('lists every flare burning, newest first, with its colour and time left; the face opens the profile, the row spectates, the zoom stays', async () => {
    // The clock stands still: on a slow machine the first draw took over a second, and 7:55 read 7:54.
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)
    const now = Math.floor(Date.now() / 1000)
    useFlares.setState({ live: [flare(C, now - 20, 197), flare(B, now - 125, 42)] })
    const m = await mount(<FlareChip />)
    const chip = byClass(m, 'statchip--flare')[0]
    expect(chip).toBeTruthy()
    expect(textOf(chip)).toContain('+1')
    expect(textOf(chip)).toMatch(/9:(39|40)/)
    expect(byClass(m, 'flarelist')).toHaveLength(0)

    ;(chip.props.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 5))
    const rows = byClass(m, 'flarelist__row')
    expect(rows).toHaveLength(2)
    // Newest first, each its own colour and its own time.
    expect((rows[0].props.style as Record<string, string>)['--flare']).toBe(flareLook(197).color)
    expect((rows[1].props.style as Record<string, string>)['--flare']).toBe(flareLook(42).color)
    expect(textOf(rows[0])).toMatch(/9:(39|40)/)
    expect(textOf(rows[1])).toMatch(/7:(55|56)/)
    expect(byClass(m, 'flarelist__swatch')).toHaveLength(2)

    // The face: their profile.
    const open = vi.spyOn(useProfileView.getState(), 'open').mockImplementation(() => {})
    useProfileView.setState({ open } as never)
    const face = byClass(m, 'profile-tap')[1]
    ;(face.props.onClick as (e: unknown) => void)({ stopPropagation: () => {}, preventDefault: () => {} })
    expect(open).toHaveBeenCalledWith(B)
    expect(spectated.pubkeys).toEqual([])

    // The rest of the row: spectate the lighter; the zoom stays where it was, and the list closes.
    const view = byClass(m, 'flarelist__view')[1]
    ;(view.props.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 5))
    expect(spectated.pubkeys).toEqual([B])
    expect(useCyberspace.getState().scaleExp).toBe(5)
    expect(useStatusPanel.getState().open).toBeNull()
    await m.unmount()
  })

  it('a row goes when its flare burns down, and the chip and the list with the last', async () => {
    const now = Math.floor(Date.now() / 1000)
    useFlares.setState({ live: [flare(C, now - 30, 197), flare(B, now - 125, 42)] })
    const m = await mount(<FlareChip />)
    ;(byClass(m, 'statchip--flare')[0].props.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 5))
    expect(byClass(m, 'flarelist__row')).toHaveLength(2)
    // B's flare burns down (the store prunes it): its row goes.
    useFlares.setState({ live: [flare(C, now - 30, 197)] })
    await new Promise((r) => setTimeout(r, 5))
    expect(byClass(m, 'flarelist__row')).toHaveLength(1)
    // The last goes: nothing left, and the panel is closed.
    useFlares.setState({ live: [] })
    await new Promise((r) => setTimeout(r, 5))
    expect(byClass(m, 'statchip--flare')).toHaveLength(0)
    expect(byClass(m, 'flarelist')).toHaveLength(0)
    expect(useStatusPanel.getState().open).toBeNull()
    await m.unmount()
  })

  it('one burned past its expiry, still in the store, is not listed', async () => {
    const now = Math.floor(Date.now() / 1000)
    useFlares.setState({ live: [flare(C, now - 10, 197), flare(B, now - FLARE_LIFE_S - 5, 42)] })
    const m = await mount(<FlareChip />)
    ;(byClass(m, 'statchip--flare')[0].props.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 5))
    expect(byClass(m, 'flarelist__row')).toHaveLength(1)
    expect(textOf(byClass(m, 'statchip--flare')[0])).not.toContain('+1')
    await m.unmount()
  })
})

describe('the flare chip among the others', () => {
  const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
  it('open, every other chip hides and it and its list stay; another open, it hides with the rest', () => {
    expect(css).toContain('.instruments:has(.flarelist) { visibility: hidden; }')
    expect(css).toContain('.instruments:has(.flarelist) :is(.statchip--flare, .flarelist),')
    // The shared rule is left as it was (hud/__tests__/chainSteps.test.tsx).
    expect(css).toContain('.instruments:has(.explorer__chiprow ~ .explorer__body, .presence--drop, .nowplaying__drop, .livechip__drop, .hudnotices__rest, .linescrub .explorer__body, .bits__grid) { visibility: hidden; }')
  })

  it('its swatch is cut by the house chamfer, never a hand-rolled clip', () => {
    const rule = css.slice(css.indexOf('.flarelist__swatch {'), css.indexOf('}', css.indexOf('.flarelist__swatch {')))
    expect(rule).not.toContain('clip-path')
    expect(rule).toContain('--chamfer')
  })
})
