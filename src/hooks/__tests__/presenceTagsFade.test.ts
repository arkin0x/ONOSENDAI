/**
 * presenceTagsFade.test.ts - the HUD marker of someone a proven break moved fades with their avatar (ruling 1 of 12-25,
 * back to spawn; look review of #1574): out where they were drawn, then in at their spawn, and never at the spawn
 * beside an empty spot while the avatar still fades where it stood (hooks/useTargets.ts presenceTags).
 */
import { describe, expect, it } from 'vitest'
import { presenceTags } from '../useTargets'
import { VERDICT_FADE_MS, verdictFadeAt } from '../../lib/verdictFade'
import type { Person } from '../../store/usePresence'

const pk = 'a'.repeat(64)
const there = { x: 10n, y: 20n, z: 30n }
const spawn = { x: 1n, y: 2n, z: 3n }
const person = (extra: Partial<Person> = {}): Person => ({ pubkey: pk, position: spawn, plane: 0, lastActive: 1, type: 'hop', checkedAt: 1, actionId: 'x', ...extra })
const skip = { me: 'f'.repeat(64), focus: '', tracked: {}, plane: 0, blocked: new Set<string>(), flaring: new Set<string>() }
const V = 1_000_000
/** What the HUD shows at `now`: each marker's place and how much of it is drawn. */
const seen = (people: Record<string, Person>, fading: Parameters<typeof presenceTags>[1], now: number) =>
  presenceTags(people, fading, skip, now).map((t) => ({ id: t.id, at: t.at, shown: t.fade ? verdictFadeAt(t.fade.mode, t.fade.at, now) : 1 }))

describe('the marker of someone a proven break moved', () => {
  it('fades out where they were while the one at their spawn waits, then fades in there', () => {
    const people = { [pk]: person({ frozen: true, verdictAt: V }) }
    const fading = { [pk]: { position: there, plane: 0 as const, at: V } }
    expect(seen(people, fading, V)).toEqual([{ id: pk, at: spawn, shown: 0 }, { id: `fading:${pk}`, at: there, shown: 1 }])
    expect(seen(people, fading, V + VERDICT_FADE_MS / 2)).toEqual([{ id: pk, at: spawn, shown: 0 }, { id: `fading:${pk}`, at: there, shown: 0.5 }])
    // The fade-out over (the store lets `fading` go then): only the spawn's, fading in.
    expect(seen(people, {}, V + VERDICT_FADE_MS * 1.5)).toEqual([{ id: pk, at: spawn, shown: 0.5 }])
    expect(seen(people, {}, V + VERDICT_FADE_MS * 2)).toEqual([{ id: pk, at: spawn, shown: 1 }])
  })

  it('sent away to a spawn not near you: their marker fades out where they were, and is gone after', () => {
    const fading = { [pk]: { position: there, plane: 0 as const, at: V } }
    expect(seen({}, fading, V + VERDICT_FADE_MS / 4)).toEqual([{ id: `fading:${pk}`, at: there, shown: 0.75 }])
    expect(seen({}, fading, V + VERDICT_FADE_MS)).toEqual([])
  })

  it('names whose it is, so hiding or blocking them hides it too, and leaves out the same people as ever', () => {
    const fading = { [pk]: { position: there, plane: 0 as const, at: V } }
    expect(presenceTags({}, fading, skip, V)[0]).toMatchObject({ pubkey: pk, presence: true })
    expect(presenceTags({}, fading, { ...skip, blocked: new Set([pk]) }, V)).toEqual([])
    expect(presenceTags({}, fading, { ...skip, plane: 1 }, V)).toEqual([])
    expect(presenceTags({}, fading, { ...skip, tracked: { [pk]: {} } }, V)).toEqual([])
  })

  it('someone never moved by a verdict has the plain marker, as before', () => {
    expect(presenceTags({ [pk]: person() }, {}, skip, V)).toEqual([{ id: pk, label: 'AAAAAAAA…', color: expect.any(String), at: spawn, presence: true }])
  })
})
