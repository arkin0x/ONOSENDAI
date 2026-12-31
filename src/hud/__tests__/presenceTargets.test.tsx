/**
 * presenceTargets.test.tsx: "N IN THIS SECTOR" counts and lists the avatars
 * you already target like everyone else nearby (arkinox, 2026-11-14: "even if
 * I'm targeting them I still want to know which avatars are nearby -- it
 * serves a different purpose"). Their row's button reads TARGETED, as it does
 * in TARGETS and on a person's card, and tapping it stops targeting them.
 * You and anyone blocked stay out. A row's picture opens that person's
 * profile over the list, and closing it comes back to the list, still open
 * (owner, 2026-11-14; modalStack, as every avatar does). No network:
 * profiles are stand-ins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  ;(globalThis as { window?: unknown }).window ??= globalThis
})

vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))
// The picture is a stand-in (no image to load); ProfileTap, which opens the profile, is the real one.
vi.mock('../ProfileBadge', async (orig) => ({ ...(await orig<typeof import('../ProfileBadge')>()), ProfilePic: () => null }))

// The store first: PresenceChip imports it, and its import cycle needs the store built.
import { useCyberspace } from '../../store/useCyberspace'
import { usePresence, type Person } from '../../store/usePresence'
import { useMutes } from '../../store/useMutes'
import { useProfileView } from '../../store/useProfileView'
import { PresenceChip, REORDER_MS, keptOrder, nearestFirst } from '../PresenceChip'
import { useStatusPanel } from '../statusPanels'
import { useChainUi } from '../../store/useChainUi'
import { useShards } from '../../store/useShards'
import { mount, textOf, type Mounted } from '../../test/elementRoot'
import type { Position } from '../../lib/space'

const ME = 'a'.repeat(64)
const FRIEND = 'b'.repeat(64)
const STRANGER = 'c'.repeat(64)
const BLOCKED = 'd'.repeat(64)
const here: Position = { x: 5n, y: 5n, z: 5n }

const person = (pubkey: string, lastActive: number): Person => ({
  pubkey, position: { ...here, x: here.x + 1n }, plane: 0, lastActive, type: 'hop', checkedAt: lastActive, actionId: pubkey.slice(0, 8), frozen: false, head: 'pass',
} as Person)

const targetRow = (pubkey: string) => ({ pubkey, npub: 'npub1x', name: null, position: here, plane: 0 as const, lastActive: null, status: 'live' as const })

let chip: Mounted | null = null

beforeEach(() => {
  useCyberspace.setState({
    identity: { ...useCyberspace.getState().identity, pubkey: ME },
    spectate: null, position: here, headPlane: 0, anchor: here, anchorPlane: 0, cursor: here, plane: 0,
    targets: { [FRIEND]: targetRow(FRIEND) },
  } as never)
  useMutes.setState({ muted: { ...useMutes.getState().muted, pubkeys: new Set([BLOCKED]) } } as never)
  usePresence.setState({
    loading: false,
    people: { [ME]: person(ME, 400), [FRIEND]: person(FRIEND, 200), [STRANGER]: person(STRANGER, 300), [BLOCKED]: person(BLOCKED, 500) },
  })
})

afterEach(async () => {
  await chip?.unmount()
  chip = null
  usePresence.setState({ people: {} })
  useProfileView.getState().close()
  useCyberspace.setState({ targets: {} } as never)
  useMutes.setState({ muted: { ...useMutes.getState().muted, pubkeys: new Set() } } as never)
})

// Compact in the status row since 2026-12-03: the people icon and the count, the words in its label.
const head = (m: Mounted) => m.all().find((h) => h.type === 'button' && String(h.props.className).split(' ').includes('statchip--presence'))!
const labelOf = (m: Mounted): string => String(head(m).props['aria-label'])
const open = async (m: Mounted): Promise<void> => { (head(m).props.onClick as () => void)(); await vi.waitFor(() => expect(head(m).props['aria-expanded']).toBe(true)) }
const rowButtons = (m: Mounted) => m.all().filter((h) => h.type === 'button' && String(h.props.className).includes('presence__target'))

describe('your targets in "N IN THIS SECTOR"', () => {
  it('counts a target with everyone else nearby, never you or anyone blocked', async () => {
    chip = await mount(<PresenceChip />)
    expect(labelOf(chip)).toBe('2 IN THIS SECTOR')
    expect(usePresence.getState().others().map((p) => p.pubkey).sort()).toEqual([FRIEND, STRANGER])
  })

  it('lists a target in recency order, not first, its button reading TARGETED', async () => {
    chip = await mount(<PresenceChip />)
    await open(chip)
    const buttons = rowButtons(chip)
    // The stranger acted more recently, so stands above the target.
    expect(buttons.map(textOf)).toEqual(['TARGET', 'TARGETED'])
    expect(buttons[1].props['aria-pressed']).toBe(true)
    expect(String(buttons[1].props.className)).toContain('is-on')
    expect(buttons[0].props['aria-pressed']).toBe(false)
    expect(String(buttons[0].props.className)).not.toContain('is-on')
  })

  it('tapping TARGETED stops targeting and the row stays, now TARGET; TARGET targets', async () => {
    chip = await mount(<PresenceChip />)
    await open(chip)
    await chip.press(/^TARGETED$/)
    expect(useCyberspace.getState().targets[FRIEND]).toBeUndefined()
    expect(rowButtons(chip).map(textOf)).toEqual(['TARGET', 'TARGET'])
    expect(labelOf(chip)).toBe('2 IN THIS SECTOR')
    // The friend's row is the second; press its button directly.
    ;(rowButtons(chip)[1].props.onClick as () => void)()
    await vi.waitFor(() => expect(rowButtons(chip!).map(textOf)).toEqual(['TARGET', 'TARGETED']))
    expect(useCyberspace.getState().targets[FRIEND]).toBeDefined()
    expect(useCyberspace.getState().targets[STRANGER]).toBeUndefined()
  })

  it('shows the chip when the only one here is a target', async () => {
    usePresence.setState({ people: { [FRIEND]: person(FRIEND, 300) } })
    chip = await mount(<PresenceChip />)
    expect(labelOf(chip)).toBe('1 IN THIS SECTOR')
    expect(textOf(head(chip))).toBe('1')
  })
})

describe('a picture in the list opens the profile', () => {
  const pictures = (m: Mounted) => m.all().filter((h) => h.type === 'button' && String(h.props.className).includes('profile-tap'))

  it('tapping a row\'s picture opens that person\'s profile, and closing it comes back to the list, still open', async () => {
    chip = await mount(<PresenceChip />)
    await open(chip)
    const pics = pictures(chip)
    // One per row, in the list's order: the stranger (more recent), then the friend.
    expect(pics).toHaveLength(2)
    ;(pics[1].props.onClick as (e: { stopPropagation: () => void; preventDefault: () => void }) => void)({ stopPropagation: () => {}, preventDefault: () => {} })
    expect(useProfileView.getState().pubkey).toBe(FRIEND)
    // The list stays open under the profile.
    expect(rowButtons(chip)).toHaveLength(2)
    // Closing the profile (its ✕, a tap outside): the list is there again.
    useProfileView.getState().close()
    await vi.waitFor(() => expect(useProfileView.getState().pubkey).toBe(null))
    expect(rowButtons(chip)).toHaveLength(2)
    expect(head(chip).props['aria-expanded']).toBe(true)
  })

  it('a picture is not the TARGET button: tapping it targets nobody', async () => {
    chip = await mount(<PresenceChip />)
    await open(chip)
    ;(pictures(chip)[0].props.onClick as (e: { stopPropagation: () => void; preventDefault: () => void }) => void)({ stopPropagation: () => {}, preventDefault: () => {} })
    expect(useProfileView.getState().pubkey).toBe(STRANGER)
    expect(useCyberspace.getState().targets[STRANGER]).toBeUndefined()
  })
})

describe('one status-row panel open at a time (owner, 2026-12-03: "we shouldn\'t be able to open multiple of these at a time")', () => {
  it('opening the CHAIN explorer (its chip or its key) closes the list; tapping the chip again closes the explorer', async () => {
    useChainUi.setState({ explorerOpen: false })
    chip = await mount(<PresenceChip />)
    await open(chip)
    useChainUi.setState({ explorerOpen: true })
    await vi.waitFor(() => expect(head(chip!).props['aria-expanded']).toBe(false))
    expect(rowButtons(chip)).toHaveLength(0)
    await open(chip)
    expect(useChainUi.getState().explorerOpen).toBe(false)
  })

  it('NEARBY opening closes the list, and the list unmounted (the chips folded away) is closed when it comes back', async () => {
    chip = await mount(<PresenceChip />)
    await open(chip)
    useShards.getState().setNearbyOpen(true)
    await vi.waitFor(() => expect(head(chip!).props['aria-expanded']).toBe(false))
    useShards.getState().setNearbyOpen(false)
    await open(chip)
    await chip.unmount()
    expect(useStatusPanel.getState().open).toBeNull()
    chip = await mount(<PresenceChip />)
    expect(head(chip).props['aria-expanded']).toBe(false)
  })
})

describe('the open list\'s order (coordinator ruling, 2026-12-03)', () => {
  it('is nearest first, the most recent first among equals', () => {
    const at = (dx: bigint, lastActive: number, pubkey: string) => ({ pubkey, position: { x: here.x + dx, y: here.y, z: here.z }, lastActive })
    const sorted = nearestFirst([at(50n, 900, 'far'), at(-3n, 100, 'idle-near'), at(3n, 200, 'near-recent'), at(20n, 999, 'mid')], here)
    expect(sorted.map((p) => p.pubkey)).toEqual(['near-recent', 'idle-near', 'mid', 'far'])
  })

  it('lists every one it counts: an idle avatar beside you is never dropped in a crowd', async () => {
    const crowd: Record<string, Person> = {}
    for (let i = 0; i < 20; i++) {
      const pk = (i + 16).toString(16).padStart(2, '0').repeat(32)
      crowd[pk] = { ...person(pk, 1000 + i), position: { ...here, x: here.x + 100n + BigInt(i) } } as Person
    }
    const idle = 'e'.repeat(64)
    crowd[idle] = { ...person(idle, 1), position: { ...here, x: here.x + 1n } } as Person
    usePresence.setState({ people: crowd })
    useCyberspace.setState({ targets: {} } as never)
    chip = await mount(<PresenceChip />)
    expect(labelOf(chip)).toBe('21 IN THIS SECTOR')
    await open(chip)
    expect(rowButtons(chip)).toHaveLength(21)
    expect(textOf(chip.all().find((h) => h.type === 'li' && String(h.props.className).includes('presence__row'))!)).toContain(idle.slice(0, 12))
  })
})

describe('the open list keeps its order while people move (coordinator, 2026-12-03)', () => {
  const at = (dx: bigint, pubkey: string, lastActive = 100) => ({ pubkey, position: { x: here.x + dx, y: here.y, z: here.z }, lastActive })
  it('keeps the order for REORDER_MS, then sorts again', () => {
    const first = keptOrder(null, [at(5n, 'a'), at(9n, 'b')], here, 1000)
    expect(first.list.map((p) => p.pubkey)).toEqual(['a', 'b'])
    // b walked in closer: the rows stay put until the order is due again.
    const moved = [at(5n, 'a'), at(1n, 'b')]
    const soon = keptOrder(first.kept, moved, here, 1000 + REORDER_MS - 1)
    expect(soon.list.map((p) => p.pubkey)).toEqual(['a', 'b'])
    expect(soon.list[1].position.x).toBe(here.x + 1n)
    expect(keptOrder(soon.kept, moved, here, 1000 + REORDER_MS).list.map((p) => p.pubkey)).toEqual(['b', 'a'])
  })

  it('sorts someone new in at once, and drops someone gone without a resort', () => {
    const first = keptOrder(null, [at(5n, 'a'), at(9n, 'b')], here, 1000)
    expect(keptOrder(first.kept, [at(5n, 'a'), at(9n, 'b'), at(2n, 'c')], here, 1001).list.map((p) => p.pubkey)).toEqual(['c', 'a', 'b'])
    const gone = keptOrder(first.kept, [at(9n, 'b')], here, 1001)
    expect(gone.list.map((p) => p.pubkey)).toEqual(['b'])
    expect(gone.kept).toBe(first.kept)
  })
})
