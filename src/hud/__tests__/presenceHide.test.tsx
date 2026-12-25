/**
 * presenceHide.test.tsx: the eyes in "N IN THIS SECTOR" (owner, 2026-12-09,
 * item #14; store/avatarHide.ts). Each row has one, after TARGET; the title
 * line has the master beside the ✕. A hidden row stays listed and counted,
 * dimmed, unless it is a target, which shows whatever its eye says. The icon
 * swaps in place: the same buttons in the same order either way. No network:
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
vi.mock('../ProfileBadge', async (orig) => ({ ...(await orig<typeof import('../ProfileBadge')>()), ProfilePic: () => null }))

import { useCyberspace } from '../../store/useCyberspace'
import { usePresence, type Person } from '../../store/usePresence'
import { PresenceChip } from '../PresenceChip'
import { AVATAR_HIDE_PREFIX, forgetAvatarHide, hiddenIn, hideChoiceFor } from '../../store/avatarHide'
import { mount, type Mounted } from '../../test/elementRoot'
import type { Position } from '../../lib/space'

const ME = 'a'.repeat(64)
const FRIEND = 'b'.repeat(64)
const STRANGER = 'c'.repeat(64)
const here: Position = { x: 5n, y: 5n, z: 5n }

const person = (pubkey: string, lastActive: number): Person => ({
  pubkey, position: { ...here, x: here.x + 1n }, plane: 0, lastActive, type: 'hop', checkedAt: lastActive, actionId: pubkey.slice(0, 8), frozen: false, head: 'pass',
} as Person)
const targetRow = (pubkey: string) => ({ pubkey, npub: 'npub1x', name: null, position: here, plane: 0 as const, lastActive: null, status: 'live' as const })

let chip: Mounted | null = null

beforeEach(() => {
  localStorage.removeItem(AVATAR_HIDE_PREFIX + ME)
  forgetAvatarHide()
  useCyberspace.setState({
    identity: { ...useCyberspace.getState().identity, pubkey: ME },
    spectate: null, position: here, headPlane: 0, anchor: here, anchorPlane: 0, cursor: here, plane: 0,
    targets: { [FRIEND]: targetRow(FRIEND) },
  } as never)
  usePresence.setState({ loading: false, people: { [FRIEND]: person(FRIEND, 200), [STRANGER]: person(STRANGER, 300) } })
})

afterEach(async () => {
  await chip?.unmount()
  chip = null
  usePresence.setState({ people: {} })
  useCyberspace.setState({ targets: {} } as never)
  localStorage.removeItem(AVATAR_HIDE_PREFIX + ME)
  forgetAvatarHide()
})

const head = (m: Mounted) => m.all().find((h) => h.type === 'button' && String(h.props.className).split(' ').includes('statchip--presence'))!
const open = async (m: Mounted): Promise<void> => { (head(m).props.onClick as () => void)(); await vi.waitFor(() => expect(head(m).props['aria-expanded']).toBe(true)) }
const eyes = (m: Mounted) => m.all().filter((h) => h.type === 'button' && String(h.props.className).split(' ').includes('presence__eye'))
const rows = (m: Mounted) => m.all().filter((h) => h.type === 'li' && String(h.props.className).includes('presence__row'))
const press = (h: { props: Record<string, unknown> }): void => { (h.props.onClick as () => void)() }

describe('hiding avatars in the sector chip', () => {
  it('has the master first, then one eye per row, all showing to start with', async () => {
    chip = await mount(<PresenceChip />)
    await open(chip)
    const e = eyes(chip)
    // Master, then the stranger (more recent), then the friend.
    expect(e.map((b) => b.props['aria-label'])).toEqual(['Hide everyone', `Hide ${STRANGER.slice(0, 12)}…`, `Hide ${FRIEND.slice(0, 12)}…`])
    expect(e.every((b) => b.props['aria-pressed'] === false)).toBe(true)
  })

  it('a row\'s eye hides that one: still listed and counted, dimmed, the buttons where they were', async () => {
    chip = await mount(<PresenceChip />)
    await open(chip)
    press(eyes(chip)[1])
    await vi.waitFor(() => expect(eyes(chip!)[1].props['aria-pressed']).toBe(true))
    expect(hiddenIn(hideChoiceFor(ME), STRANGER)).toBe(true)
    expect(head(chip).props['aria-label']).toBe('2 IN THIS SECTOR')
    expect(rows(chip)).toHaveLength(2)
    expect(String(rows(chip)[0].props.className)).toContain('is-hidden')
    expect(eyes(chip)).toHaveLength(3)
    // Shown again.
    press(eyes(chip)[1])
    await vi.waitFor(() => expect(eyes(chip!)[1].props['aria-pressed']).toBe(false))
    expect(String(rows(chip)[0].props.className)).not.toContain('is-hidden')
  })

  it('the master hides everyone; a target keeps its row lit, since it still shows', async () => {
    chip = await mount(<PresenceChip />)
    await open(chip)
    press(eyes(chip)[0])
    await vi.waitFor(() => expect(eyes(chip!)[0].props['aria-pressed']).toBe(true))
    expect(eyes(chip).map((b) => b.props['aria-pressed'])).toEqual([true, true, true])
    expect(String(rows(chip)[0].props.className)).toContain('is-hidden')
    expect(String(rows(chip)[1].props.className)).not.toContain('is-hidden')
    // The target's eye is open, as they are in view; its choice is kept (pressed) for when they are not a target.
    expect(String(eyes(chip)[2].props.className)).not.toContain('is-hidden')
    expect(String(eyes(chip)[1].props.className)).toContain('is-hidden')
    // And back: everyone shown.
    press(eyes(chip)[0])
    await vi.waitFor(() => expect(eyes(chip!)[0].props['aria-pressed']).toBe(false))
    expect(eyes(chip).every((b) => b.props['aria-pressed'] === false)).toBe(true)
  })
})
