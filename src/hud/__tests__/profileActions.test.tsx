/**
 * profileActions.test.tsx - someone's profile card has the avatar card's
 * actions (arkinox, 2026-12-11: "The avatar modal has useful stuff, and this
 * same stuff should be in the profile modal too"): TARGET, SPECTATE, CHAT and
 * ADD TO CREW, then BLOCK, and each does on the profile card what it does on
 * the avatar card. Your own profile has none of them.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

const P = 'ab'.repeat(32)
const calls = vi.hoisted(() => ({ log: [] as string[] }))
const kind0 = vi.hoisted(() => ({ pubkey: '', event: null as unknown }))

vi.mock('../../lib/relay', async (real) => ({
  ...(await real<typeof import('../../lib/relay')>()),
  onAuthChange: () => () => {},
  onCanonicalSignIn: () => () => {},
  signInFailed: () => false,
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => (kind0.event ? [kind0.event] : [])),
  queryAnyChecked: vi.fn(async () => ({ events: [], trouble: null })),
  askEach: vi.fn(async () => []),
  askRelay: vi.fn(async (url: string) => ({ url, outcome: 'answered', events: [] })),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/inbox', async (real) => ({ ...(await real<typeof import('../../lib/inbox')>()), relaysFor: async () => ['wss://relay.test'] }))
vi.mock('../../lib/spectator', async (real) => ({
  ...(await real<typeof import('../../lib/spectator')>()),
  spectate: vi.fn(async (pk: string) => { calls.log.push(`spectate ${pk}`) }),
}))
vi.mock('../../store/terrainShare', async (real) => {
  const r = await real<typeof import('../../store/terrainShare')>()
  return { ...r, addCrew: vi.fn(async (pk: string) => { calls.log.push(`crew ${pk}`); return true }) }
})
vi.mock('../../store/useChat', async (real) => ({
  ...(await real<typeof import('../../store/useChat')>()),
  sendKey: () => ({ lookupId: 'l', keyHex: '00', height: 1 }),
}))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))

import { mount, textOf, type Mounted } from '../../test/elementRoot'
import { PersonCard } from '../PersonModal'
import { ProfileView } from '../ProfileView'
import { useProfileView } from '../../store/useProfileView'
import { useCyberspace } from '../../store/useCyberspace'
import { useChat } from '../../store/useChat'
import { useSecrets } from '../../store/useSecrets'
import { useMutes } from '../../store/useMutes'
import { useProfiles } from '../../store/useProfiles'

const ACTIONS = ['TARGET', 'SPECTATE', 'CHAT', 'ADD TO CREW', 'BLOCK']
const realToggle = useCyberspace.getState().toggleTarget
const realAtHead = useCyberspace.getState().atHead
const realStartTo = useChat.getState().startTo
const realBlock = useMutes.getState().block

/** The words on the card's action row, in order. */
function actionRow(m: Mounted): string[] {
  const row = m.all().find((h) => String(h.props.className ?? '').includes('person__actions'))
  if (!row) return []
  return row.children.filter((c) => typeof c !== 'string' && c.type === 'button').map((c) => textOf(c))
}

const avatarCard = (): Promise<Mounted> => mount(<PersonCard pubkey={P} shard={null} onClose={() => calls.log.push('close')} Preview={() => null} />)
const profileCard = async (): Promise<Mounted> => {
  useProfileView.getState().open(P)
  return mount(<ProfileView />)
}

/** What each action did, pressed on a fresh card, with the card's own close written as "close". */
async function pressEach(open: () => Promise<Mounted>, onProfile: boolean): Promise<Record<string, string[]>> {
  const done: Record<string, string[]> = {}
  for (const words of ACTIONS) {
    calls.log.length = 0
    const m = await open()
    await m.press(new RegExp(`^${words}$`))
    // The profile card closes through its store, not a prop: written the same way.
    if (onProfile && useProfileView.getState().pubkey === null) calls.log.unshift('close')
    done[words] = [...calls.log]
    await m.unmount()
    useProfileView.setState({ pubkey: null, editing: false })
  }
  return done
}

beforeEach(() => {
  kind0.event = { id: 'e'.repeat(64), pubkey: P, kind: 0, created_at: 1_700_000_000, sig: 'f'.repeat(128), tags: [], content: JSON.stringify({ name: 'Goose' }) }
  // The profile cache knows them, as it does once they have been seen in the world.
  useProfiles.setState((s) => ({ profiles: { ...s.profiles, [P]: { pubkey: P, name: 'Goose', picture: null, about: null, nip05: null, at: 1_700_000_000 } } }) as never)
  useCyberspace.setState({
    toggleTarget: (pk: string, name: string | null) => { calls.log.push(`target ${pk} ${name}`) },
    atHead: () => true,
  } as never)
  useSecrets.setState({ current: { l: { keyHex: '00', height: 1 } } } as never)
  useChat.setState({ startTo: (m: { pubkey: string; label: string }) => { calls.log.push(`chat ${m.pubkey} ${m.label}`) } } as never)
  useMutes.setState({ block: async (pk: string) => { calls.log.push(`block ${pk}`); return { ok: false, reason: 'test' } } } as never)
})

afterEach(() => {
  useCyberspace.setState({ toggleTarget: realToggle, atHead: realAtHead } as never)
  useChat.setState({ startTo: realStartTo } as never)
  useMutes.setState({ block: realBlock } as never)
  useProfileView.setState({ pubkey: null, editing: false })
})

describe('the profile card has the avatar card\'s actions (arkinox, 2026-12-11)', () => {
  it('shows TARGET, SPECTATE, CHAT, ADD TO CREW, then BLOCK, as the avatar card does, over the kind 0', async () => {
    const avatar = await avatarCard()
    expect(actionRow(avatar)).toEqual(ACTIONS)
    await avatar.unmount()
    const profile = await profileCard()
    expect(actionRow(profile)).toEqual(ACTIONS)
    // The kind 0 details stay, under the actions.
    const order = profile.all().map((h) => String(h.props.className ?? ''))
    expect(order.findIndex((c) => c.includes('person__actions'))).toBeLessThan(order.findIndex((c) => c.includes('secret__rule')))
    await profile.unmount()
  })

  it('each action does on the profile card what it does on the avatar card', async () => {
    const avatar = await pressEach(avatarCard, false)
    const profile = await pressEach(profileCard, true)
    expect(profile).toEqual(avatar)
    expect(avatar.TARGET).toEqual([`target ${P} Goose`])
    expect(avatar.SPECTATE).toEqual(['close', `spectate ${P}`])
    expect(avatar.CHAT).toEqual(['close', `chat ${P} Goose`])
    expect(avatar['ADD TO CREW']).toEqual([`crew ${P}`])
    expect(avatar.BLOCK).toEqual([`block ${P}`])
  })

  it('CHAT tags the same name from both cards when the kind 0 has a name and a display_name', async () => {
    // The profile card heads itself "Goose Prime" (display_name first); CHAT still tags what the avatar card does.
    kind0.event = { id: 'e'.repeat(64), pubkey: P, kind: 0, created_at: 1_700_000_000, sig: 'f'.repeat(128), tags: [], content: JSON.stringify({ name: 'Goose', display_name: 'Goose Prime' }) }
    const avatar = await pressEach(avatarCard, false)
    const profile = await pressEach(profileCard, true)
    expect(avatar.CHAT).toEqual(['close', `chat ${P} Goose`])
    expect(profile.CHAT).toEqual(avatar.CHAT)
    const m = await profileCard()
    expect(m.says('Goose Prime')).toBe(true)
    await m.unmount()
  })

  it('dims CHAT on both cards alike when chat cannot be used from here', async () => {
    useCyberspace.setState({ atHead: () => false } as never)
    for (const open of [avatarCard, profileCard]) {
      const m = await open()
      const [chat] = m.buttons(/^CHAT$/)
      expect(chat.props.disabled).toBe(true)
      expect(chat.props.title).toBe('Come back to your head to talk')
      await m.unmount()
      useProfileView.setState({ pubkey: null, editing: false })
    }
  })

  it('your own profile has none of them', async () => {
    const me = useCyberspace.getState().identity.pubkey
    kind0.event = null
    useProfileView.getState().open(me)
    const m = await mount(<ProfileView />)
    expect(m.says('EDIT PROFILE')).toBe(true)
    for (const words of ACTIONS) expect(m.buttons(new RegExp(`^${words}$`))).toEqual([])
    await m.unmount()
  })
})
