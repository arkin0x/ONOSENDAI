/**
 * audioFadeEnd.test.tsx: hidden audio's two spheres on the deploy bar, by
 * its real steppers (owner, 2026-11-29): FADE START, the full-volume sphere
 * held inside the region, and FADE END, the silent sphere, always past FADE
 * START and free to reach past the region's walls. Each steps by one gibson
 * and takes a typed number; neither ever changes the other ("don't make them
 * change the other's value"). And inside a room turned off with the chip's X,
 * a FADE change leaves the room off, the height and the bag settings as they
 * were. No network.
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
import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { resetDoorSecrets } from '../../store/doorSecrets'
import { useBuilder } from '../../store/useBuilder'
import { useCyberspace } from '../../store/useCyberspace'
import { useInventory } from '../../store/useInventory'
import { resetOpenedChests } from '../../store/useOpenedChests'
import { useShards } from '../../store/useShards'
import { DeployBar } from '../DeployBar'
import { Vector3, type Object3D } from 'three'
import type { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { AudioSphereGhost, pendingRadii } from '../../scene/AudioSphereGhost'
import { r3fRoot } from '../../test/r3fRoot'
import { useStash } from '../stash'

const S = () => useShards.getState()
const C = () => useCyberspace.getState()
const me = (): string => C().identity.pubkey
// An exact gibson (no cell's centre on all three axes), so one step is a gibson; 2, 2 and 3 gibsons from its height-4 region's low corner.
const CURSOR: Position = { x: (1n << 70n) + 0x1d3c5a7f2n, y: (1n << 60n) + 0x2b2n, z: (1n << 72n) + 0x7e3n }
const HEIGHT = 4
// The middle of a height-9 region, near enough: 200 gibsons from its low x wall, 256 from the others, on an exact gibson.
const MIDDLE: Position = { x: (1n << 70n) + 200n, y: (1n << 60n) + 256n, z: (1n << 72n) + 256n }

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

/** The words a row's value shows. */
function valueOf(bar: Mounted, label: string): string {
  const b = bar.all().find((h) => h.props['aria-label'] === label)
  if (!b) throw new Error(`no value labelled ${label}`)
  return textOf(b)
}

/** The AUTO toggle of a row: the one whose title says what automatic is. */
function autoOf(bar: Mounted, title: string): Host {
  const b = bar.all().find((h) => h.type === 'button' && h.props.title === title)
  if (!b) throw new Error(`no AUTO titled ${title}`)
  return b
}

/** Tap a value, type into it, and press Enter. */
async function typeInto(bar: Mounted, valueLabel: string, fieldLabel: string, text: string): Promise<void> {
  const b = bar.all().find((h) => h.props['aria-label'] === valueLabel)!
  ;(b.props.onClick as () => void)()
  await new Promise((r) => setTimeout(r, 5))
  const field = bar.all().find((h) => h.type === 'input' && h.props['aria-label'] === fieldLabel)
  if (!field) throw new Error(`no field ${fieldLabel}`)
  ;(field.props.onChange as (e: unknown) => void)({ target: { value: text } })
  await new Promise((r) => setTimeout(r, 5))
  const typed = bar.all().find((h) => h.type === 'input' && h.props['aria-label'] === fieldLabel)!
  ;(typed.props.onKeyDown as (e: unknown) => void)({ key: 'Enter', preventDefault: () => undefined, stopPropagation: () => undefined })
  await new Promise((r) => setTimeout(r, 5))
}

describe('FADE START and FADE END on the deploy bar (owner, 2026-11-29)', () => {
  it('shows both rows; FADE END starts one step past FADE START, steps by one, and cannot go below it', async () => {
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
    expect(pendingAudio().fadeEnd).toBe(3)
    await tap(bar, 'Larger fade end')
    expect(pendingAudio().fadeEnd).toBe(4)
    await tap(bar, 'Smaller fade end')
    expect(pendingAudio().fadeEnd).toBe(3)
    await tap(bar, 'Smaller fade end')
    expect(pendingAudio().fadeEnd).toBe(2)
    expect(stepper(bar, 'Smaller fade end').props.disabled).toBe(true)
    expect(pendingAudio().fade).toBe(1)
    await bar.unmount()
    S().cancelDeploy()
  })

  it('both go past the nearest wall, up to their caps from anywhere (owner, 2026-12-03)', async () => {
    S().startDeployAudio({ ...audio, fade: 1, fadeEnd: 3 })
    S().setDeployHeight(HEIGHT)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    // FADE START stops one short of FADE END.
    await tap(bar, 'Larger sphere')
    expect(pendingAudio().fade).toBe(2)
    expect(stepper(bar, 'Larger sphere').props.disabled).toBe(true)
    // FADE END goes on past the wall 2.5 gibsons away, a gibson a tap, and
    // stops at its cap at height 4: 14 (FADE START's is 13).
    expect(stepper(bar, 'Larger fade end').props.title).toBeUndefined()
    for (let i = 0; i < 20; i++) if (!stepper(bar, 'Larger fade end').props.disabled) await tap(bar, 'Larger fade end')
    expect(pendingAudio().fadeEnd).toBe(14)
    expect(valueOf(bar, 'Type fade end')).toBe('14')
    expect(stepper(bar, 'Larger fade end').props.disabled).toBe(true)
    expect(stepper(bar, 'Larger fade end').props.title).toBe('As far as it goes at this height')
    // The typing tip names the cap.
    expect(bar.all().find((h) => h.props['aria-label'] === 'Type fade end')!.props.title).toBe('Tap to type, 3 to 14')
    // FADE START now goes past the wall too, to its cap, 13.
    for (let i = 0; i < 20; i++) if (!stepper(bar, 'Larger sphere').props.disabled) await tap(bar, 'Larger sphere')
    expect(pendingAudio().fade).toBe(13)
    expect(pendingAudio().fadeEnd).toBe(14)
    // A number typed past the cap is held at it.
    await typeInto(bar, 'Type fade end', 'Fade end', '999')
    expect(pendingAudio().fadeEnd).toBe(14)
    await bar.unmount()
    S().cancelDeploy()
  })

  it('a FADE END past the cap (set elsewhere) shows and deploys at the cap', async () => {
    S().startDeployAudio({ ...audio, fade: 1, fadeEnd: 500 })
    S().setDeployHeight(HEIGHT)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    expect(valueOf(bar, 'Type fade end')).toBe('14')
    expect(stepper(bar, 'Larger fade end').props.disabled).toBe(true)
    // One tap down steps from what is shown, not from the 500 behind it.
    await tap(bar, 'Smaller fade end')
    expect(pendingAudio().fadeEnd).toBe(13)
    await bar.unmount()
    S().cancelDeploy()
  })

  it('the owner’s case: FADE START up and back down by one, and FADE END stays exactly where it was', async () => {
    useCyberspace.setState({ position: MIDDLE, anchor: MIDDLE, cursor: MIDDLE })
    S().startDeployAudio({ ...audio })
    S().setDeployHeight(9)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    // Both automatic: FADE START half the way to the nearest wall (100.25), FADE END one gibson past it, written out whole (102).
    expect(valueOf(bar, 'Type fade start')).toBe('100')
    expect(valueOf(bar, 'Type fade end')).toBe('102')
    expect(autoOf(bar, 'Half the way to the nearest wall').props['aria-pressed']).toBe(true)
    expect(autoOf(bar, 'One step past FADE START').props['aria-pressed']).toBe(true)
    // FADE END first, up to 140.
    for (let i = 0; i < 38; i++) await tap(bar, 'Larger fade end')
    expect(pendingAudio().fadeEnd).toBe(140)
    expect(pendingAudio().fade).toBeUndefined()
    // FADE START up a gibson at a time to one short of FADE END, where + stops; FADE END never moves.
    for (let i = 0; i < 45; i++) if (!stepper(bar, 'Larger sphere').props.disabled) await tap(bar, 'Larger sphere')
    expect(pendingAudio().fade).toBe(139)
    expect(stepper(bar, 'Larger sphere').props.disabled).toBe(true)
    expect(pendingAudio().fadeEnd).toBe(140)
    // And back down: FADE END stays at 140, not FADE START plus one.
    for (let i = 0; i < 11; i++) await tap(bar, 'Smaller sphere')
    expect(pendingAudio().fade).toBe(128)
    expect(pendingAudio().fadeEnd).toBe(140)
    expect(valueOf(bar, 'Type fade end')).toBe('140')
    // FADE END comes down to one past FADE START, and no further.
    for (let i = 0; i < 20; i++) if (!stepper(bar, 'Smaller fade end').props.disabled) await tap(bar, 'Smaller fade end')
    expect(pendingAudio().fadeEnd).toBe(129)
    expect(pendingAudio().fade).toBe(128)
    expect(autoOf(bar, 'Half the way to the nearest wall').props['aria-pressed']).toBe(false)
    expect(autoOf(bar, 'One step past FADE START').props['aria-pressed']).toBe(false)
    await bar.unmount()
    S().cancelDeploy()
  })

  it('FADE START raised from automatic writes FADE END out where it was shown, so it does not follow', async () => {
    useCyberspace.setState({ position: MIDDLE, anchor: MIDDLE, cursor: MIDDLE })
    S().startDeployAudio({ ...audio })
    S().setDeployHeight(9)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    await tap(bar, 'Larger sphere')
    expect(pendingAudio().fade).toBe(101)
    expect(pendingAudio().fadeEnd).toBe(102)
    // One short of FADE END: + is off, and FADE END is still 102.
    expect(stepper(bar, 'Larger sphere').props.disabled).toBe(true)
    await bar.unmount()
    S().cancelDeploy()
  })

  it('a typed number is taken, held inside its range, and changes only its own value', async () => {
    useCyberspace.setState({ position: MIDDLE, anchor: MIDDLE, cursor: MIDDLE })
    S().startDeployAudio({ ...audio, fade: 64, fadeEnd: 142 })
    S().setDeployHeight(9)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    await typeInto(bar, 'Type fade end', 'Fade end', '300')
    expect(pendingAudio().fadeEnd).toBe(300)
    expect(pendingAudio().fade).toBe(64)
    await typeInto(bar, 'Type fade start', 'Fade start', '173')
    expect(pendingAudio().fade).toBe(173)
    expect(pendingAudio().fadeEnd).toBe(300)
    // Past the nearest wall (200.5 gibsons away) is fine now: held one short of FADE END, 299.
    await typeInto(bar, 'Type fade start', 'Fade start', '999')
    expect(pendingAudio().fade).toBe(299)
    // Under FADE START: held at one past it.
    await typeInto(bar, 'Type fade end', 'Fade end', '5')
    expect(pendingAudio().fadeEnd).toBe(300)
    expect(pendingAudio().fade).toBe(299)
    await bar.unmount()
    S().cancelDeploy()
  })

  it('FADE START\u2019s AUTO never moves a FADE END set by hand: off while the automatic sphere would reach it (review of #1010)', async () => {
    useCyberspace.setState({ position: MIDDLE, anchor: MIDDLE, cursor: MIDDLE })
    // The automatic FADE START here is 100 (half of 200.5); FADE END set by hand at 90, under it.
    S().startDeployAudio({ ...audio, fade: 64, fadeEnd: 90 })
    S().setDeployHeight(9)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    const startAuto = (): Host => bar.all().find((h) => h.type === 'button' && String(h.props.title ?? '').startsWith('Half the way to the nearest wall'))!
    expect(startAuto().props.disabled).toBe(true)
    ;(startAuto().props.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 5))
    expect(pendingAudio().fade).toBe(64)
    expect(pendingAudio().fadeEnd).toBe(90)
    await bar.unmount()
    S().cancelDeploy()
  })

  it('FADE START\u2019s AUTO from a hand-set FADE START writes an automatic FADE END out where it was shown', async () => {
    useCyberspace.setState({ position: MIDDLE, anchor: MIDDLE, cursor: MIDDLE })
    // FADE START 30 by hand, FADE END automatic: 31 on screen, under the automatic START of 100, so AUTO is off.
    S().startDeployAudio({ ...audio, fade: 30 })
    S().setDeployHeight(9)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    const startAuto = (): Host => bar.all().find((h) => h.type === 'button' && String(h.props.title ?? '').startsWith('Half the way to the nearest wall'))!
    expect(startAuto().props.disabled).toBe(true)
    // FADE END raised past it: AUTO is on offer, and taking it leaves FADE END at 150.
    await typeInto(bar, 'Type fade end', 'Fade end', '150')
    expect(startAuto().props.disabled).toBe(false)
    ;(startAuto().props.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 5))
    expect(pendingAudio().fade).toBeUndefined()
    expect(pendingAudio().fadeEnd).toBe(150)
    await bar.unmount()
    S().cancelDeploy()
  })

  it('AUTO is always there, lit while automatic; a tap on it puts only its own value back', async () => {
    useCyberspace.setState({ position: MIDDLE, anchor: MIDDLE, cursor: MIDDLE })
    S().startDeployAudio({ ...audio, fade: 64, fadeEnd: 142 })
    S().setDeployHeight(9)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    const startAuto = (): Host => autoOf(bar, 'Half the way to the nearest wall')
    const endAuto = (): Host => autoOf(bar, 'One step past FADE START')
    expect(startAuto().props['aria-pressed']).toBe(false)
    ;(startAuto().props.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 5))
    expect(pendingAudio().fade).toBeUndefined()
    expect(pendingAudio().fadeEnd).toBe(142)
    expect(startAuto().props['aria-pressed']).toBe(true)
    ;(endAuto().props.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 5))
    expect(pendingAudio().fadeEnd).toBeUndefined()
    await bar.unmount()
    S().cancelDeploy()
  })

  it('in a room left OUTSIDE, the FADE steppers change only the spheres (owner, 2026-11-29)', async () => {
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
    // The ROOM card's switch reads its state: a tap on SEALED IN ROOM leaves it outside.
    await bar.press('SEALED IN ROOM')
    const outside = (): Host | undefined => bar.buttons('NOT SEALED - OUTSIDE')[0]
    expect(outside()).toBeTruthy()
    // The height chosen before the room (HEIGHT) is not the room's (HEIGHT + 2): it comes back as it was, not one up.
    expect(S().deployHeight).toBe(HEIGHT)
    S().setDeployBag({ riddle: 'kept' })
    await tap(bar, 'Larger fade end')
    await tap(bar, 'Larger sphere')
    expect(pendingAudio().fade).toBe(2)
    expect(pendingAudio().fadeEnd).toBe(3)
    expect(outside()).toBeTruthy()
    expect(S().deployRoomSnap).toBeNull()
    expect(S().deployHeight).toBe(HEIGHT)
    expect(S().deployBag.riddle).toBe('kept')
    await bar.unmount()
    S().cancelDeploy()
  })
})

/** Press the button saying `words` inside the group labelled `group`. */
async function pressIn(bar: Mounted, group: string, words: string): Promise<void> {
  const g = bar.all().find((h) => h.props['aria-label'] === group)
  if (!g) throw new Error(`no group ${group}`)
  const find = (h: Host | string): Host | undefined => typeof h === 'string' ? undefined : h.type === 'button' && textOf(h) === words ? h : h.children.map(find).find(Boolean)
  const b = find(g)
  if (!b) throw new Error(`no ${words} in ${group}`)
  if (b.props.disabled) throw new Error(`${words} in ${group} is disabled`)
  ;(b.props.onClick as () => void)()
  await new Promise((r) => setTimeout(r, 5))
}

describe('the FADE cards carry their rings’ colours (owner, 2026-12-10)', () => {
  it('FADE START’s tile and card are tinted blue and FADE END’s red, with no new words; TRIGGER ZONE keeps the blue', async () => {
    S().startDeployAudio({ ...audio, fade: 3, fadeEnd: 7 })
    S().setDeployHeight(HEIGHT)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    const cls = (type: string, pick: (h: Host) => boolean): string => String(bar.all().find((h) => h.type === type && pick(h))?.props.className ?? '')
    const tile = (id: string): string => cls('button', (h) => h.props['data-card'] === id)
    const card = (label: string): string => cls('section', (h) => String(h.props['aria-label'] ?? '').startsWith(`${label},`))
    expect(tile('fade')).toContain('is-fade-start')
    expect(tile('fadeend')).toContain('is-fade-end')
    expect(card('FADE START')).toContain('is-fade-start')
    expect(card('FADE END')).toContain('is-fade-end')
    // Only those two: START, REPEAT and the rest stay as they were.
    expect(tile('start')).not.toMatch(/is-fade-/)
    expect(tile('repeat')).not.toMatch(/is-fade-/)
    // A one-shot's FADE START is its TRIGGER ZONE: the same sphere, the same blue.
    await bar.press('ONCE')
    expect(card('TRIGGER ZONE')).toContain('is-fade-start')
    await bar.unmount()
    S().cancelDeploy()
  })
})

describe('the rings are the size their cards say (owner, 2026-12-10)', () => {
  /** A sphere's rings in the ghost: their radius in gibsons, measured off the drawn points (every one the same distance from the centre), times 2^scaleExp gibsons a scene unit. */
  function measured(scene: Object3D, which: 'start' | 'end'): number {
    const group = scene.getObjectByName(`fade-${which}-rings`)
    if (!group) throw new Error(`no fade-${which}-rings`)
    const lines = group.children[0] as LineSegments2
    lines.updateWorldMatrix(true, false)
    const centre = group.getWorldPosition(new Vector3())
    const data = (lines.geometry.getAttribute('instanceStart') as unknown as { data: { array: Float32Array } }).data.array
    const d: number[] = []
    for (let i = 0; i < data.length; i += 3) d.push(new Vector3(data[i], data[i + 1], data[i + 2]).applyMatrix4(lines.matrixWorld).distanceTo(centre))
    for (const x of d) expect(x).toBeCloseTo(d[0], 6)
    return d[0] * 2 ** C().scaleExp
  }

  it('each ring’s radius, measured in the scene, is the number its card shows, through the steppers and at every zoom', async () => {
    S().startDeployAudio({ ...audio, fade: 3, fadeEnd: 7 })
    S().setDeployHeight(HEIGHT)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    const ghost = await r3fRoot()
    await ghost.render(<AudioSphereGhost landingAt={() => [3, -2, 5]} />)
    const scene = ghost.state().scene
    const check = async (start: number, end: number): Promise<void> => {
      for (const scaleExp of [0, 1, 3]) {
        useCyberspace.setState({ scaleExp })
        await ghost.frame()
        // The cards render whole gibsons, whatever the zoom.
        expect([valueOf(bar, 'Type fade start'), valueOf(bar, 'Type fade end')]).toEqual([String(start), String(end)])
        expect(measured(scene, 'start')).toBeCloseTo(Number(valueOf(bar, 'Type fade start')), 6)
        expect(measured(scene, 'end')).toBeCloseTo(Number(valueOf(bar, 'Type fade end')), 6)
      }
      useCyberspace.setState({ scaleExp: 0 })
    }
    await check(3, 7)
    await tap(bar, 'Larger fade end')
    await check(3, 8)
    await tap(bar, 'Larger sphere')
    await check(4, 8)
    await typeInto(bar, 'Type fade end', 'Fade end', '14')
    await check(4, 14)
    await ghost.unmount()
    await bar.unmount()
    S().cancelDeploy()
  })

  it('an AUTO FADE START is drawn at the exact sphere the ears use, and its card shows it to the nearest whole gibson', async () => {
    S().startDeployAudio({ ...audio, fadeEnd: 9 })
    S().setDeployHeight(HEIGHT)
    useShards.setState({ deployHeightAuto: false })
    const bar = await mount(<DeployBar />)
    const ghost = await r3fRoot()
    await ghost.render(<AudioSphereGhost landingAt={() => [0, 0, 0]} />)
    await ghost.frame()
    const shown = Number(valueOf(bar, 'Type fade start'))
    expect(measured(ghost.state().scene, 'start')).toBeCloseTo(pendingRadii().inner, 6)
    expect(Math.abs(measured(ghost.state().scene, 'start') - shown)).toBeLessThanOrEqual(0.5)
    expect(measured(ghost.state().scene, 'end')).toBeCloseTo(Number(valueOf(bar, 'Type fade end')), 6)
    await ghost.unmount()
    await bar.unmount()
    S().cancelDeploy()
  })
})

describe('START, REPEAT and WALK ONLY on the deploy bar (owner ruling 2026-11-30)', () => {
  it('set the item\'s play settings in place, and EVERY ENTRY only for something that starts by itself', async () => {
    S().startDeployAudio({ ...audio, autoplay: true, loop: true, retrigger: 'once', walkOnly: false })
    S().setDeployHeight(HEIGHT)
    const bar = await mount(<DeployBar />)
    expect(bar.says('FADE START')).toBe(true)
    await bar.press('ONCE')
    expect(pendingAudio()).toMatchObject({ loop: false, retrigger: 'once' })
    // A one-shot: its inner sphere is the trigger zone.
    expect(bar.says('TRIGGER ZONE')).toBe(true)
    await bar.press('EVERY ENTRY')
    expect(pendingAudio()).toMatchObject({ loop: false, retrigger: 'auto' })
    // ON TAP waits for ONCE or LOOP (nothing changes REPEAT for you).
    expect(bar.buttons('ON TAP')[0]?.props.disabled).toBe(true)
    await bar.press('ONCE')
    await bar.press('ON TAP')
    expect(pendingAudio().autoplay).toBe(false)
    expect(bar.buttons('EVERY ENTRY')[0]?.props.disabled).toBe(true)
    await bar.press('LOOP')
    expect(pendingAudio().loop).toBe(true)
    // WALK ONLY by its own buttons.
    await pressIn(bar, 'Walk only', 'ON')
    expect(pendingAudio().walkOnly).toBe(true)
    await pressIn(bar, 'Walk only', 'OFF')
    expect(pendingAudio().walkOnly).toBe(false)
    // The spheres are untouched by any of it.
    expect(pendingAudio().fade).toBeUndefined()
    await bar.unmount()
    S().cancelDeploy()
  })
})

describe('the cards, reviewed (#1030)', () => {
  it('nothing changes REPEAT for you: with EVERY ENTRY, ON TAP is off with its reason until ONCE or LOOP is picked (owner\'s rule; review of #1030)', async () => {
    S().startDeployAudio({ ...audio, autoplay: true, loop: false, retrigger: 'auto' })
    S().setDeployHeight(HEIGHT)
    const bar = await mount(<DeployBar />)
    const g = bar.all().find((h) => h.props['aria-label'] === 'Start')!
    const find = (h: Host | string): Host | undefined => typeof h === 'string' ? undefined : h.type === 'button' && textOf(h) === 'ON TAP' ? h : h.children.map(find).find(Boolean)
    const onTap = find(g)!
    expect(onTap.props.disabled).toBe(true)
    expect(onTap.props.title).toBe('Only with ONCE or LOOP')
    // Asked directly, the store moves nothing else either.
    S().setDeployAudioPlay({ autoplay: false })
    expect(pendingAudio()).toMatchObject({ autoplay: false, loop: false, retrigger: 'auto' })
    S().setDeployAudioPlay({ autoplay: true })
    await pressIn(bar, 'Repeat', 'ONCE')
    await pressIn(bar, 'Start', 'ON TAP')
    expect(pendingAudio()).toMatchObject({ autoplay: false, loop: false, retrigger: 'once' })
    await pressIn(bar, 'Start', 'BY ITSELF')
    await pressIn(bar, 'Repeat', 'LOOP')
    await pressIn(bar, 'Start', 'ON TAP')
    expect(pendingAudio()).toMatchObject({ autoplay: false, loop: true })
    await bar.unmount()
    S().cancelDeploy()
  })

  it('a tap on the choice already lit does nothing at all', async () => {
    S().startDeployAudio({ ...audio, autoplay: true, loop: true })
    S().setDeployHeight(HEIGHT)
    const bar = await mount(<DeployBar />)
    const before = S().pending
    await pressIn(bar, 'Repeat', 'LOOP')
    await pressIn(bar, 'Start', 'BY ITSELF')
    expect(S().pending).toBe(before)
    await bar.unmount()
    S().cancelDeploy()
  })

  it('while it hides, the cards are disabled and a stepper changes nothing', async () => {
    S().startDeployAudio({ ...audio, fade: 1 })
    S().setDeployHeight(HEIGHT)
    useShards.setState({ deployStatus: 'working' })
    const bar = await mount(<DeployBar />)
    const deck = bar.all().find((h) => h.type === 'fieldset')
    expect(deck?.props.disabled).toBe(true)
    const b = stepper(bar, 'Larger sphere')
    ;(b.props.onPointerDown as (e: unknown) => void)({ clientX: 0, clientY: 0, stopPropagation: () => undefined, preventDefault: () => undefined })
    ;(b.props.onPointerUp as () => void)()
    expect(pendingAudio().fade).toBe(1)
    useShards.setState({ deployStatus: 'idle' })
    await bar.unmount()
    S().cancelDeploy()
  })
})
