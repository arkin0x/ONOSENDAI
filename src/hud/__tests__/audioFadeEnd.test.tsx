/**
 * audioFadeEnd.test.tsx: hidden audio's two spheres on the deploy bar, by
 * its real steppers (owner, 2026-11-29): FADE START, the full-volume sphere
 * held inside the region, and FADE END, the silent sphere, always past FADE
 * START and free to reach past the region's walls. And inside a room turned
 * off with the chip's X, a FADE change leaves the room off, the height and
 * the bag settings as they were. No network.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}
// Timers and listeners only: nothing here draws to a real window.
;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { document?: unknown }).document ??= { addEventListener: () => undefined, removeEventListener: () => undefined, body: { nodeType: 1 } }

const relay = vi.hoisted(() => ({ events: [] as Array<{ kind: number; pubkey: string; tags: string[][] }>, asked: [] as string[] }))
// The card's one shared canvas lives outside the card (scene/CardSpin): here, what it is asked to draw.
vi.mock('../../scene/CardSpin', () => ({ CardSpin: ({ shard, wide }: { shard: { name: string } | null; wide?: boolean }) => <div aria-label={`${shard?.name}, turning`} style={{ width: wide ? '100%' : 160 }} /> }))
vi.mock('../../lib/relay', () => {
  const answer = async (f: { kinds?: number[]; authors?: string[]; '#d'?: string[] }): Promise<unknown[]> => {
    relay.asked.push(...(f['#d'] ?? []))
    return relay.events.filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (!f['#d'] || f['#d'].includes(e.tags.find((t) => t[0] === 'd')?.[1] ?? '')))
  }
  return {
    publishMany: vi.fn(async (_r: string[], ev: (typeof relay.events)[number]) => { relay.events.push(ev); return { ok: true } }),
    query: vi.fn(answer),
    queryAny: vi.fn((_r: string[], f: Parameters<typeof answer>[0]) => answer(f)),
    // The reads that tell a refusal from nothing: this relay always answers.
    queryChecked: vi.fn(async (f: Parameters<typeof answer>[0]) => ({ events: await answer(f), trouble: null })),
    queryAnyChecked: vi.fn(async (_r: string[], f: Parameters<typeof answer>[0]) => ({ events: await answer(f), trouble: null })),
    queryEach: vi.fn(async () => []),
    relaySet: () => ['wss://relay.test'],
    // The backup relay's sign-in line (RelayTrouble BackupTrouble): signed in.
    onAuthChange: () => () => {},
    signInFailed: () => false,
  }
})
// The turning model draws to a canvas; the bar's cover measures a real box.
vi.mock('../../scene/ShardSpin', () => ({ ShardSpin: () => null }))
vi.mock('../../hooks/useCover', () => ({ useCover: () => () => undefined }))
vi.mock('../ui/Switch', () => ({ Field: () => null, Switch: () => null }))

import { forgeKey } from '../../lib/chests'
import type { AudioItem } from '../../lib/audioItem'
import type { Position } from '../../lib/space'
import { mount, type Host, type Mounted } from '../../test/elementRoot'
import { resetDoorSecrets } from '../../store/doorSecrets'
import { useBuilder } from '../../store/useBuilder'
import { useCyberspace } from '../../store/useCyberspace'
import { useInventory } from '../../store/useInventory'
import { resetOpenedChests } from '../../store/useOpenedChests'
import { useShards } from '../../store/useShards'
import { DeployBar } from '../DeployBar'
import { useStash } from '../stash'

const S = () => useShards.getState()
const C = () => useCyberspace.getState()
const me = (): string => C().identity.pubkey
// An exact gibson (no cell's centre on all three axes), so one step is a gibson; 2, 2 and 3 gibsons from its height-4 region's low corner.
const CURSOR: Position = { x: (1n << 70n) + 0x1d3c5a7f2n, y: (1n << 60n) + 0x2b2n, z: (1n << 72n) + 0x7e3n }
const HEIGHT = 4

const audio: AudioItem = {
  title: 'Drip', about: '', url: 'https://blossom.test/' + 'ab'.repeat(32), mime: 'audio/mpeg', hash: 'ab'.repeat(32),
  originalHash: 'cd'.repeat(32), size: 2048, keyHex: 'ef'.repeat(32), nonceHex: '01'.repeat(12), autoplay: true, loop: true, retrigger: 'once', walkOnly: false,
}

beforeEach(() => {
  relay.events = []
  relay.asked = []
  localStorage.removeItem('onosendai:door-secrets')
  localStorage.removeItem('onosendai:chests-opened')
  resetDoorSecrets()
  resetOpenedChests()
  useShards.setState({ mine: [], deleted: {}, deletedBags: {}, discovered: {}, pending: null, deployHeight: 0, deployUnit: 0, deployTurn: [0, 0, 0], deployStatus: 'idle', deployError: null, selectedSecret: null, deployLeaveOut: [], deployRoomSnap: null, deployInto: null, placedLast: null })
  useBuilder.getState().exit()
  useStash.getState().close()
  useInventory.setState({ owner: me(), items: {}, storage: 'memory' })
  useCyberspace.setState({ live: true, position: CURSOR, anchor: CURSOR, cursor: CURSOR, buildStep: 0, spectate: null, exploreIndex: null, transit: null })
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here */ })
})

/** The stepper button with this label. */
function stepper(bar: Mounted, label: string): Host {
  const b = bar.all().find((h) => h.type === 'button' && h.props['aria-label'] === label)
  if (!b) throw new Error(`no button labelled ${label}`)
  return b
}

/** A tap on a scroll-safe stepper (useRepeatable): down, then up. */
async function tap(bar: Mounted, label: string): Promise<void> {
  const b = stepper(bar, label)
  if (b.props.disabled) throw new Error(`${label} is disabled`)
  ;(b.props.onPointerDown as (e: unknown) => void)({ clientX: 0, clientY: 0, stopPropagation: () => undefined, preventDefault: () => undefined })
  ;(b.props.onPointerUp as () => void)()
  await new Promise((r) => setTimeout(r, 5))
}

const pendingAudio = (): AudioItem => { const p = S().pending; if (p?.type !== 'audio') throw new Error('no audio'); return p.audio }

describe('FADE START and FADE END on the deploy bar (owner, 2026-11-29)', () => {
  it('shows both rows; FADE END starts one step past FADE START and cannot go below it', async () => {
    S().startDeployAudio({ ...audio, fade: 1 })
    S().setDeployHeight(HEIGHT)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    expect(bar.says('FADE START')).toBe(true)
    expect(bar.says('FADE END')).toBe(true)
    // Inner 1, one step a gibson: the outer is 2, its lowest.
    expect(stepper(bar, 'Smaller fade end').props.disabled).toBe(true)
    expect(stepper(bar, 'Larger fade end').props.disabled).toBe(false)
    await tap(bar, 'Larger fade end')
    expect(pendingAudio().fadeEnd).toBe(4)
    await tap(bar, 'Smaller fade end')
    expect(pendingAudio().fadeEnd).toBe(2)
    expect(stepper(bar, 'Smaller fade end').props.disabled).toBe(true)
    await bar.unmount()
    S().cancelDeploy()
  })

  it('FADE END is never held inside the region: 2 gibsons from a corner it steps past the walls', async () => {
    S().startDeployAudio({ ...audio, fade: 1 })
    S().setDeployHeight(HEIGHT)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    // FADE START stops at the nearest wall, 2.5 gibsons away.
    expect(stepper(bar, 'Larger sphere').props.disabled).toBe(false)
    await tap(bar, 'Larger sphere')
    expect(pendingAudio().fade).toBe(2)
    expect(stepper(bar, 'Larger sphere').props.disabled).toBe(true)
    // FADE END goes on past the 16-gibson region.
    for (let i = 0; i < 5; i++) await tap(bar, 'Larger fade end')
    expect(pendingAudio().fadeEnd).toBe(64)
    expect(bar.says('64')).toBe(true)
    await bar.unmount()
    S().cancelDeploy()
  })

  it('a FADE START at or past a chosen FADE END takes FADE END back to one step past it', async () => {
    S().startDeployAudio({ ...audio, fade: 1, fadeEnd: 2 })
    S().setDeployHeight(HEIGHT)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    await tap(bar, 'Larger sphere')
    expect(pendingAudio().fade).toBe(2)
    expect(pendingAudio().fadeEnd).toBeUndefined()
    await bar.unmount()
    S().cancelDeploy()
  })

  it('in a room with the room turned off, the FADE steppers change only the spheres (owner, 2026-11-29)', async () => {
    const lock = forgeKey('Silver Key')
    S().startPlaceDoor()
    S().setDeployHeight(HEIGHT + 2)
    S().placeChest()
    await S().sealPlacedChest({ name: 'North Door', lock: { pubkey: lock.itemPubkey, label: 'Silver Key' }, requires: 'the Silver Key', contents: [] })
    expect(S().deployError).toBeNull()
    S().cancelDeploy()
    useShards.setState({ deployInto: null })
    S().startDeployAudio({ ...audio, fade: 1 })
    S().setDeployHeight(HEIGHT)
    const bar = await mount(<DeployBar />)
    expect(bar.says('North Door')).toBe(true)
    await bar.press('×')
    expect(bar.says('North Door')).toBe(false)
    expect(S().deployHeight).toBe(HEIGHT)
    S().setDeployBag({ riddle: 'kept' })
    await tap(bar, 'Larger sphere')
    await tap(bar, 'Larger fade end')
    expect(pendingAudio().fade).toBe(2)
    expect(bar.says('North Door')).toBe(false)
    expect(S().deployRoomSnap).toBeNull()
    expect(S().deployHeight).toBe(HEIGHT)
    expect(S().deployBag.riddle).toBe('kept')
    await bar.unmount()
    S().cancelDeploy()
  })
})
