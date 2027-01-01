/**
 * auroraSkySpectate.test.tsx: spectating, the sky is the Aurora of the room the person you watch stands in (owner,
 * 2027-01-01: a spectator far away saw no Aurora over him). A VIEW of your own is still out of the room: black.
 *
 * Real AuroraSky in a real R3F root; the room's sky is set in the store as store/useAuroras.ts leaves it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { Mesh, ShaderMaterial } from 'three'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { AuroraSky } from '../AuroraSky'
import { useAuroras } from '../../store/useAuroras'
import { useCyberspace } from '../../store/useCyberspace'

let r: R3fRoot
let before: ReturnType<typeof useCyberspace.getState>
let aurorasBefore: ReturnType<typeof useAuroras.getState>

beforeEach(async () => {
  before = useCyberspace.getState()
  aurorasBefore = useAuroras.getState()
  useAuroras.setState({ sky: '#8a2be2', seen: 'd'.repeat(64), room: { lookupId: '2'.repeat(64) } as never })
  r = await r3fRoot(undefined, { frameClock: true })
})

afterEach(async () => {
  await r?.unmount()
  useAuroras.setState({ sky: aurorasBefore.sky, seen: aurorasBefore.seen, room: aurorasBefore.room })
  useCyberspace.setState({ focus: before.focus, spectate: null } as never)
})

/** The dome, after `n` frames: whether it is drawn, and how bright its zenith is. */
async function dome(n: number): Promise<{ on: boolean; zenith: number }> {
  for (let i = 0; i < n; i++) await r.frame()
  let found: Mesh | null = null
  r.state().scene.traverse((o) => { if (o instanceof Mesh && (o.material as ShaderMaterial).uniforms?.uZenith) found = o })
  expect(found).not.toBeNull()
  const m = found! as Mesh
  const c = (m.material as ShaderMaterial).uniforms.uZenith.value
  return { on: m.visible, zenith: c.r + c.g + c.b }
}

describe('the sky while you spectate', () => {
  it('is the Aurora of the room they stand in', async () => {
    useCyberspace.setState({
      focus: { position: before.position, plane: 0, label: 'VIEW', drive: true, view: true },
      spectate: { pubkey: 'd'.repeat(64), npub: '', events: [], actions: [], lastActive: 0, status: 'live', known: null },
    } as never)
    await r.render(createElement(AuroraSky, { axes: useCyberspace.getState().axes() }))
    const d = await dome(400)
    expect(d.on).toBe(true)
    expect(d.zenith).toBeGreaterThan(0)
  })

  it('a VIEW of your own is out of the room: black, as before', async () => {
    useCyberspace.setState({ focus: { position: before.position, plane: 0, label: 'VIEW', drive: true, view: true }, spectate: null } as never)
    await r.render(createElement(AuroraSky, { axes: useCyberspace.getState().axes() }))
    // Black: the dome may still be up while its fade runs out, but never lit.
    const d = await dome(400)
    expect(d.zenith).toBe(0)
  })
})
