/**
 * avatarBehindYou.test.tsx: your avatar seen from behind in VIEW (store/followView.ts). Beside a gravity well you are
 * drawn once, not twice: the second body is only the well's reflection of a first person nobody sees (review of #1396).
 * And a tap on yourself opens your card, unless the mouse is captured, which points at nothing.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
}

const seen = vi.hoisted(() => ({ target: null as null | { yields?: boolean; onTap: () => void }, locked: false }))
vi.mock('../AvatarShape', async () => {
  const { createElement } = await import('react')
  return { AvatarShape: (p: { outline?: boolean; firstPerson?: boolean }) => createElement('group', { name: p.outline ? 'proven-outline' : p.firstPerson ? 'inside' : 'whole' }) }
})
vi.mock('../TapTarget', async (real) => ({ ...(await real<object>()), TapTarget: (p: never) => { seen.target = p; return null } }))
vi.mock('../../hooks/useMouseLock', async (real) => ({ ...(await real<object>()), mouseLocked: () => seen.locked }))
vi.mock('../../store/useAvatars', async (real) => ({ ...(await real<object>()), useAvatarShard: () => null }))

import { act, createElement } from 'react'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { Avatar } from '../Avatar'
import { useCyberspace } from '../../store/useCyberspace'
import { useFollowView } from '../../store/followView'
import { useGravityWells } from '../../store/useGravityWells'
import { usePersonCard } from '../../store/usePersonCard'

let r: R3fRoot
const before = useCyberspace.getState()
const count = (name: string): number => { let n = 0; r.state().scene.traverse((o) => { if (o.name === name) n++ }); return n }

beforeEach(async () => {
  seen.target = null; seen.locked = false
  useCyberspace.setState({ identity: { ...before.identity, pubkey: 'c'.repeat(64) }, walking: true, focus: null, scaleExp: 0, spectate: null, exploreIndex: null })
  useGravityWells.setState({ owners: [{ wells: [{}] }] as never })
  r = await r3fRoot()
  await r.render(createElement(Avatar))
})
afterEach(async () => {
  await r.unmount()
  useCyberspace.setState({ identity: before.identity, walking: false, focus: before.focus, scaleExp: before.scaleExp })
  useGravityWells.setState({ owners: [] })
  useFollowView.setState({ on: false, outside: false, away: false })
  usePersonCard.setState(usePersonCard.getInitialState())
})

it('beside a gravity well: inside, a whole body for the reflection alone; from outside, one body', async () => {
  expect([count('inside'), count('whole')]).toEqual([1, 1])
  await act(async () => useFollowView.setState({ outside: true }))
  expect([count('inside'), count('whole')]).toEqual([0, 1])
  await act(async () => useFollowView.setState({ outside: false }))
  expect([count('inside'), count('whole')]).toEqual([1, 1])
})

it('from outside a tap on you opens your card, leaving it to nothing behind you; a captured mouse opens nothing', async () => {
  expect(seen.target).toBeNull()
  await act(async () => useFollowView.setState({ outside: true }))
  expect(seen.target!.yields).toBe(false)
  const open = vi.spyOn(usePersonCard.getState(), 'open')
  seen.locked = true
  seen.target!.onTap()
  expect(open).not.toHaveBeenCalled()
  seen.locked = false
  seen.target!.onTap()
  expect(open).toHaveBeenCalledWith('c'.repeat(64))
})
