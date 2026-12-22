/**
 * shardOffer.test.tsx - a tap on a shard offers its card on the OPEN chip, it
 * does not open it (owner, 2026-12-05; hud/shardOffer.ts, hud/ShardOfferChip.tsx,
 * scene/WorldShards.tsx tapPlaced): the tap shows the chip and opens nothing;
 * the chip's tap opens the card the tap used to open and the chip goes;
 * another shard's tap takes its place; a tap on nothing, on a block or on one
 * of the other kinds clears it, a drag does not; Escape clears it; seeds,
 * messages, chests, doors, sounds, blueprints and items still open at once.
 * The layout is measured in a browser by scripts/shard-offer-probe.mjs.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { mount, settled, textOf } from '../../test/elementRoot'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})
vi.mock('../../lib/workers', async (orig) => ({ ...(await orig() as object), postProof: () => {}, cancelProof: () => {} }))
// Nothing here may reach a relay.
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig() as object), publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), relaySet: () => ['wss://relay.test'] }))
// VIEW's finger rule, held here: whether this tap moved the cursor onto the item's cell.
const view = vi.hoisted(() => ({ moves: false, asked: [] as unknown[] }))
vi.mock('../../hooks/useViewTouch', async (orig) => ({
  ...(await orig() as object),
  shardTapMovesCursor: (at: unknown) => { view.asked.push(at); return view.moves },
}))

import { clearShardOffer, installShardOfferTaps, isShardOfferKey, offerShard, SHARD_OFFER_CODE, SHARD_OFFER_KEY, offerWords, setDrawnShards, takeShardOffer, useShardOffer } from '../shardOffer'
import { offerChipDrawn, openOfferByKey, openOfferedShard, ShardOfferChip, ShardOfferLine, useShardOfferWatch } from '../ShardOfferChip'
import { AIM_EVERY_MS, placedAimAt, shardHitCell, tapPlaced } from '../../scene/WorldShards'
import { useCyberspace } from '../../store/useCyberspace'
import { cursorMovedBy, surfaceCell } from '../../lib/viewTap'
import { canonicalQuaternion, viewAxes } from '../../lib/space'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Ray, Sprite, SpriteMaterial, Vector3 } from 'three'
import { useTv } from '../../store/useTv'
import { noHudApplies } from '../noHud'
import { useShards, type WorldItem } from '../../store/useShards'
import { escapeTop, pointerEscapeOpen, registerEscape, topEscape } from '../../hooks/useEscape'

;(globalThis as { window?: unknown }).window ??= globalThis

const at = { x: 1n, y: 2n, z: 3n }
const item = (key: string, type: WorldItem['type'], name?: string): WorldItem => ({
  key, type, at, plane: 0, height: 0, mine: false,
  ...(type === 'shard' ? { shard: { id: key, name: name ?? '', unit: 0, extent: 8, mode: 'solid', vertices: [], faces: [], up: false, spin: 0, updatedAt: 0 } } : {}),
} as unknown as WorldItem)

const WORLD = [
  item('tower', 'shard', 'Tower'),
  item('arch', 'shard', 'Arch'),
  item('blank', 'shard', ''),
  item('seed', 'seed'),
  item('note', 'message'),
  item('chest', 'chest'),
  item('sound', 'audio'),
  item('card', 'blueprint'),
  item('key', 'key'),
]
let world: WorldItem[] = WORLD
const selectSecret = vi.fn((key: string | null) => useShards.setState({ selectedSecret: key }))

beforeEach(() => {
  world = WORLD
  view.moves = false
  view.asked = []
  selectSecret.mockClear()
  useShardOffer.setState({ offer: null })
  useShards.setState({
    selectedSecret: null,
    drawnItems: () => world,
    worldItems: () => world,
    secretByEvent: (k: string) => world.find((w) => w.key === k) ?? null,
    selectSecret,
  } as never)
})
afterEach(() => { clearShardOffer() })

describe('a tap on a placed shard', () => {
  it('shows the chip with the shard\'s name, and opens no card', () => {
    tapPlaced('tower')
    expect(useShardOffer.getState().offer).toEqual({ key: 'tower', name: 'Tower' })
    expect(selectSecret).not.toHaveBeenCalled()
    expect(useShards.getState().selectedSecret).toBeNull()
  })

  it('another shard\'s tap takes the chip\'s place', () => {
    tapPlaced('tower')
    tapPlaced('arch')
    expect(useShardOffer.getState().offer).toEqual({ key: 'arch', name: 'Arch' })
    expect(selectSecret).not.toHaveBeenCalled()
  })

  it('a shard with no name is offered as OPEN SHARD', () => {
    tapPlaced('blank')
    expect(offerWords(useShardOffer.getState().offer!.name)).toBe('Open shard')
    expect(offerWords('  Tower ')).toBe('Open Tower')
  })

  it('VIEW with a finger: the cursor still goes onto its cell, and the same tap offers it', () => {
    view.moves = true
    tapPlaced('tower')
    expect(view.asked).toEqual([at])
    expect(useShardOffer.getState().offer?.key).toBe('tower')
    expect(selectSecret).not.toHaveBeenCalled()
  })
})

describe('the other kinds still open at once', () => {
  it('a seed (drawn as a shard is) opens its card, and clears no chip itself', () => {
    tapPlaced('seed')
    expect(selectSecret).toHaveBeenCalledWith('seed')
    expect(useShardOffer.getState().offer).toBeNull()
  })

  it('a seed in VIEW with a finger keeps its two taps: the cursor first, then the card', () => {
    view.moves = true
    tapPlaced('seed')
    expect(selectSecret).not.toHaveBeenCalled()
    view.moves = false
    tapPlaced('seed')
    expect(selectSecret).toHaveBeenCalledWith('seed')
  })

  it('an item the scene no longer resolves opens as before', () => {
    tapPlaced('nowhere')
    expect(selectSecret).toHaveBeenCalledWith('nowhere')
  })

  it('messages, chests, doors, sounds, blueprints and items open from their own taps, never through the chip', () => {
    const src = (f: string): string => readFileSync(new URL(`../../scene/${f}`, import.meta.url), 'utf8')
    // Messages, coins, sounds, blueprints and keys (WorldMessages), chests and doors (ChestLooks): selectSecret at once.
    expect(src('WorldMessages.tsx')).toMatch(/const open = \(\): void => useShards\.getState\(\)\.selectSecret\(w\.key\)/)
    expect(src('ChestLooks.tsx')).toMatch(/onTap=\{\(\) => useShards\.getState\(\)\.selectSecret\(w\.key\)\}/)
    for (const f of ['WorldMessages.tsx', 'ChestLooks.tsx', 'WorldSeeds.tsx', 'HiddenAudio.tsx', 'SoundMark.tsx', 'LookMark.tsx', 'ItemModel.tsx']) {
      expect(src(f), f).not.toMatch(/shardOffer|offerShard/)
    }
    // The placed shard's target goes through tapPlaced, the one scene entry that offers.
    expect(src('WorldShards.tsx')).toMatch(/const tap = useCallback\(\(ray: Ray, camera\?: Camera\) => tapPlaced\(shardKey, ray, drawn\.current, camera\), \[shardKey\]\)/)
    expect(src('WorldShards.tsx').match(/selectSecret\(/g)).toHaveLength(1)
  })
})

describe('VIEW with a finger: the cursor goes where the tap hit the shard, never its origin', () => {
  // The owner (2026-12-05): "tapping should always go to where you tapped for the cursor not to the shard's origin".
  const axes = viewAxes(canonicalQuaternion())
  const cursor = { x: 1000n, y: 2000n, z: 3000n }
  // A shard five cells a side, its origin's cell ten cells along the view from the cursor (render z -10).
  const origin = cursorMovedBy(cursor, [0, 0, -10], axes, 0)
  const drawn = (): Mesh => {
    const m = new Mesh(new BoxGeometry(5, 5, 5), new MeshBasicMaterial())
    m.position.set(0, 0, -10)
    m.updateMatrixWorld(true)
    return m
  }
  /** A ray from the eye at render (x, y, 10) straight along the view. */
  const look = (x: number, y: number): Ray => new Ray(new Vector3(x, y, 10), new Vector3(0, 0, -1))
  let was: ReturnType<typeof useCyberspace.getState>
  beforeEach(() => {
    was = useCyberspace.getState()
    useCyberspace.setState({ cursor, anchor: cursor, scaleExp: 0, buildStep: null, axes: () => axes } as never)
    world = [{ ...item('big', 'shard', 'Hall'), at: origin } as WorldItem, { ...item('seed2', 'seed'), at: origin } as WorldItem]
  })
  afterEach(() => { useCyberspace.setState({ cursor: was.cursor, anchor: was.anchor, scaleExp: was.scaleExp, buildStep: was.buildStep, axes: was.axes } as never) })

  it('the hit cell is the cell in front of the face the ray met, two cells right and one up where it met it', () => {
    const hit = shardHitCell(look(2, 1), drawn())
    // The near face is at z -7.5: the cell in front of it is 7 along, as a block's face gives the cell a block would fill.
    expect(hit).toEqual(cursorMovedBy(cursor, [2, 1, -7], axes, 0))
    expect(hit).not.toEqual(origin)
    // A miss is no cell: the caller keeps the origin (a fingertip's tap beside a speck).
    expect(shardHitCell(look(9, 0), drawn())).toBeNull()
  })

  it('a shard tap moves the cursor to that cell, and still offers the shard', () => {
    view.moves = true
    tapPlaced('big', look(-2, 2), drawn())
    expect(view.asked).toEqual([cursorMovedBy(cursor, [-2, 2, -7], axes, 0)])
    expect(view.asked[0]).not.toEqual(origin)
    expect(useShardOffer.getState().offer?.key).toBe('big')
    expect(selectSecret).not.toHaveBeenCalled()
  })

  it('a held finger aims at the same cell (scene/ViewTapLayer.tsx reads the target\'s aimAt with the ray)', () => {
    expect(placedAimAt('big', look(2, -2), drawn())).toEqual(cursorMovedBy(cursor, [2, -2, -7], axes, 0))
  })

  it('a tap beside what it draws (its fingertip box) keeps the origin\'s cell', () => {
    tapPlaced('big', look(9, 0), drawn())
    expect(view.asked).toEqual([origin])
  })

  it('a seed keeps its origin\'s cell (only shards were asked for)', () => {
    tapPlaced('seed2', look(2, 1), drawn())
    expect(view.asked).toEqual([origin])
  })

  it('a shard turned and scaled in a group: the cell of the face the ray meets as it is drawn, not as it was made', () => {
    // A unit box scaled 5 by 3 by 7, turned a quarter about up, in a group ten cells along the view: drawn 7 wide, 3
    // high and 5 deep, its near face at -7.5. Unturned it would be 5 wide with its near face at -6.5.
    const g = new Group()
    g.position.set(0, 0, -10)
    g.rotation.y = Math.PI / 2
    const m = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial())
    m.scale.set(5, 3, 7)
    g.add(m)
    g.updateMatrixWorld(true)
    expect(shardHitCell(look(3, 1), g)).toEqual(cursorMovedBy(cursor, [3, 1, -7], axes, 0))
    expect(shardHitCell(look(-3, -1), g)).toEqual(cursorMovedBy(cursor, [-3, -1, -7], axes, 0))
    // Past its height (1.5 each way) and its turned width (3.5 each way): no cell.
    expect(shardHitCell(look(0, 1.6), g)).toBeNull()
    expect(shardHitCell(look(3.6, 0), g)).toBeNull()
  })

  it('what is hidden is passed over: the ray meets what is drawn behind it, and a hidden shard is met nowhere', () => {
    const g = new Group()
    const front = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial())
    front.position.set(0, 0, -6)
    front.visible = false
    g.add(front, drawn())
    g.updateMatrixWorld(true)
    expect(shardHitCell(look(0, 0), g)).toEqual(cursorMovedBy(cursor, [0, 0, -7], axes, 0))
    g.visible = false
    expect(shardHitCell(look(0, 0), g)).toBeNull()
  })

  it('with the view\'s camera, what is drawn facing it (a sprite) is met too', () => {
    const sprite = new Sprite(new SpriteMaterial())
    sprite.position.set(0, 0, -10)
    sprite.scale.set(2, 2, 1)
    sprite.updateMatrixWorld(true)
    const camera = new PerspectiveCamera(60, 1, 0.1, 100)
    camera.position.set(0, 0, 10)
    camera.updateMatrixWorld(true)
    expect(shardHitCell(look(0.3, 0.3), sprite, camera)).toEqual(cursorMovedBy(cursor, [0, 0, -10], axes, 0))
  })

  it('a held finger measures again only when it moves, and then at most every AIM_EVERY_MS', () => {
    const d = drawn()
    const first = cursorMovedBy(cursor, [2, 1, -7], axes, 0)
    expect(placedAimAt('big', look(2, 1), d, undefined, 1000)).toEqual(first)
    // The shard pushed back to -20: a finger moving within AIM_EVERY_MS of the last measure keeps that cell.
    d.position.set(0, 0, -20)
    d.updateMatrixWorld(true)
    expect(placedAimAt('big', look(1, 1), d, undefined, 1000 + AIM_EVERY_MS / 2)).toEqual(first)
    // Past it, measured again.
    const back = cursorMovedBy(cursor, [1, 1, -17], axes, 0)
    expect(placedAimAt('big', look(1, 1), d, undefined, 1000 + AIM_EVERY_MS)).toEqual(back)
    // Held still, never measured again, however long: the ghost does not flicker (the shard moved home meanwhile).
    d.position.set(0, 0, -10)
    d.updateMatrixWorld(true)
    expect(placedAimAt('big', look(1, 1), d, undefined, 9000)).toEqual(back)
    // The tap itself always measures afresh.
    view.moves = true
    tapPlaced('big', look(-1, 0), d)
    expect(view.asked).toEqual([cursorMovedBy(cursor, [-1, 0, -7], axes, 0)])
  })

  it('surfaceCell: a point on a face between cells is the cell on the eye\'s side, snapped to the cursor\'s step', () => {
    expect(surfaceCell([0, 0, -7.5], [0, 0, -1], cursor, cursor, 0, axes)).toEqual(cursorMovedBy(cursor, [0, 0, -7], axes, 0))
    // Seen from behind (the ray going +z), the same face point is the cell behind it.
    expect(surfaceCell([0, 0, -7.5], [0, 0, 1], cursor, cursor, 0, axes)).toEqual(cursorMovedBy(cursor, [0, 0, -8], axes, 0))
    // Zoomed to 2^4 with the cursor's step at 2^2: whole cells of the zoom, in steps of the cursor.
    const at16 = { x: 1024n, y: 2048n, z: 3072n }
    expect(surfaceCell([3.2, 0, 0], [0, 0, -1], at16, at16, 4, axes, 2)).toEqual({ x: 1024n + 48n, y: 2048n, z: 3072n })
  })
})

describe('the chip', () => {
  it('says OPEN and the name beside the shard icon; its tap opens that shard\'s card and the chip goes', async () => {
    tapPlaced('tower')
    const m = await mount(createElement(ShardOfferChip))
    const [b] = m.buttons('Open Tower')
    expect(b).toBeDefined()
    expect(b.props['aria-label']).toBe('Open Tower')
    expect(String(b.props.className)).toContain('statchip--offer')
    expect(String(b.props.className)).toContain('chamfered')
    // The pyramid every shard wears (ItemIcon), never an emoji.
    expect(m.all().some((h) => String(h.props.className ?? '').includes('item-icon'))).toBe(true)
    expect(textOf(b)).not.toMatch(/\p{Extended_Pictographic}/u)
    await m.press('Open Tower')
    expect(selectSecret).toHaveBeenCalledTimes(1)
    expect(selectSecret).toHaveBeenCalledWith('tower')
    expect(useShardOffer.getState().offer).toBeNull()
    await settled()
    expect(m.buttons('Open').length).toBe(0)
    await m.unmount()
  })

  it('opens the shard a later tap offered, not the first', async () => {
    tapPlaced('tower')
    const m = await mount(createElement(ShardOfferChip))
    tapPlaced('arch')
    await settled()
    expect(m.buttons('Open Tower').length).toBe(0)
    await m.press('Open Arch')
    expect(selectSecret).toHaveBeenCalledWith('arch')
    await m.unmount()
  })

  it('Escape clears it and opens nothing', async () => {
    tapPlaced('tower')
    const m = await mount(createElement(ShardOfferChip))
    expect(escapeTop()).toBe(true)
    await settled()
    expect(useShardOffer.getState().offer).toBeNull()
    expect(selectSecret).not.toHaveBeenCalled()
    expect(m.buttons('Open').length).toBe(0)
    // Nothing left on the stack of its own.
    expect(escapeTop()).toBe(false)
    await m.unmount()
  })

  it('a shard gone since its tap (deleted, muted) takes the chip with it', async () => {
    tapPlaced('tower')
    const m = await mount(createElement(ShardOfferChip))
    world = WORLD.filter((w) => w.key !== 'tower')
    useShards.setState({ secretByEvent: (k: string) => world.find((w) => w.key === k) ?? null } as never)
    await settled()
    expect(useShardOffer.getState().offer).toBeNull()
    expect(m.buttons('Open').length).toBe(0)
    await m.unmount()
  })

  it('its line at the foot of the stack is nothing at all until a shard is offered, so it leaves no gap', async () => {
    const m = await mount(createElement(ShardOfferLine))
    expect(m.all()).toHaveLength(0)
    tapPlaced('tower')
    await settled()
    const line = m.all().find((h) => h.props.className === 'shardoffer-line')
    expect(line).toBeDefined()
    expect(m.buttons('Open Tower')).toHaveLength(1)
    clearShardOffer()
    await settled()
    expect(m.all()).toHaveLength(0)
    await m.unmount()
  })

  it('takes once: a second take after the chip went opens nothing', () => {
    offerShard('tower', 'Tower')
    expect(takeShardOffer()).toBe('tower')
    expect(takeShardOffer()).toBeNull()
    openOfferedShard()
    expect(selectSecret).not.toHaveBeenCalled()
  })
})

describe("the chip's key (owner, 2026-12-14: clicking a shard must keep the lock; \"let's do Y to open the shard chip toast\")", () => {
  it('is Y, behind one constant', () => {
    expect(SHARD_OFFER_CODE).toBe('KeyY')
    expect(SHARD_OFFER_KEY).toBe('Y')
    expect(isShardOfferKey('KeyY')).toBe(true)
    expect(isShardOfferKey('Enter')).toBe(false)
    expect(isShardOfferKey('KeyE')).toBe(false)
  })

  it('on the Escape stack it keeps the look: Esc still clears it, but it is no card for the captured mouse', async () => {
    tapPlaced('tower')
    const m = await mount(createElement(ShardOfferChip))
    expect(topEscape()?.layer).toBe('chip')
    expect(pointerEscapeOpen()).toBe(false)
    expect(escapeTop()).toBe(true)
    expect(useShardOffer.getState().offer).toBeNull()
    await m.unmount()
  })

  it('opens the offered shard as the click does, and the chip goes; a held key opens once', async () => {
    const m = await mount(createElement(ShardOfferLine))
    offerShard('tower', 'Tower')
    await settled()
    expect(offerChipDrawn()).toBe(true)
    expect(openOfferByKey(false)).toBe(true)
    expect(selectSecret).toHaveBeenCalledTimes(1)
    expect(selectSecret).toHaveBeenCalledWith('tower')
    expect(useShardOffer.getState().offer).toBeNull()
    await settled()
    // Nothing offered: left alone.
    expect(openOfferByKey(true)).toBe(false)
    offerShard('arch', 'Arch')
    await settled()
    expect(openOfferByKey(true)).toBe(true)
    expect(selectSecret).toHaveBeenCalledTimes(1)
    await m.unmount()
  })

  it('only while the chip is drawn (review of #1278): with the stack taken away (a shard being placed, HOSAKA\'s offer, a crowded screen) the offer stays and Y does nothing', async () => {
    offerShard('tower', 'Tower')
    // App draws no stack while deploying: no line, no chip.
    expect(offerChipDrawn()).toBe(false)
    expect(openOfferByKey(false)).toBe(false)
    expect(selectSecret).not.toHaveBeenCalled()
    expect(useShardOffer.getState().offer).not.toBeNull()
    // The stack back, the chip with it: Y opens it.
    const m = await mount(createElement(ShardOfferLine))
    await settled()
    expect(openOfferByKey(false)).toBe(true)
    expect(selectSecret).toHaveBeenCalledWith('tower')
    await m.unmount()
    expect(offerChipDrawn()).toBe(false)
  })

  it('the chips on the Escape stack never stop it (review of #1278: VIEW\'s bar, the ride\'s, NOW PLAYING, who is here)', async () => {
    const m = await mount(createElement(ShardOfferLine))
    const chips = [registerEscape('chip', () => {}), registerEscape('chip', () => {})]
    offerShard('tower', 'Tower')
    await settled()
    expect(openOfferByKey(false)).toBe(true)
    expect(selectSecret).toHaveBeenCalledWith('tower')
    for (const off of chips) off()
    await m.unmount()
  })

  it('left alone under a dialog: a modal, or anything aria-modal (the FIELD SURVEY card); the MENU open beside it, Y opens it (review of #1334)', async () => {
    const m = await mount(createElement(ShardOfferLine))
    offerShard('tower', 'Tower')
    await settled()
    expect(offerChipDrawn()).toBe(true)
    const modal = registerEscape('modal', () => {})
    expect(openOfferByKey(false)).toBe(false)
    modal()
    const doc = (globalThis as { document?: unknown }).document
    ;(globalThis as { document?: unknown }).document = { querySelector: (q: string) => (q.includes('aria-modal') ? {} : null) }
    try { expect(openOfferByKey(false)).toBe(false) } finally { (globalThis as { document?: unknown }).document = doc }
    expect(selectSecret).not.toHaveBeenCalled()
    expect(useShardOffer.getState().offer).not.toBeNull()
    const menu = registerEscape('menu', () => {})
    try { expect(openOfferByKey(false)).toBe(true) } finally { menu() }
    expect(selectSecret).toHaveBeenCalledWith('tower')
    clearShardOffer()
    expect(openOfferByKey(false)).toBe(false)
    await m.unmount()
  })

  it("printed as a keycap right of the name, as GO prints V (owner, 2026-12-14); no words of instruction; the click still opens it", async () => {
    tapPlaced('tower')
    const m = await mount(createElement(ShardOfferChip))
    const k = m.all().find((h) => String(h.props.className ?? '').includes('statchip__key'))!
    expect(String(k.props.className)).toBe('statchip__key')
    expect(k.type).toBe('kbd')
    const kids = m.all().filter((h) => /statchip__(words|key)/.test(String(h.props.className ?? '')))
    expect(kids.map((h) => String(h.props.className))).toEqual(['statchip__words', 'statchip__key'])
    expect(k.props['aria-hidden']).toBe(true)
    expect(textOf(k)).toBe('Y')
    const [b] = m.buttons('Open Tower')
    expect(b.props['aria-keyshortcuts']).toBe('Y')
    expect(b.props.title).toBe('Open Tower')
    await m.press('Open Tower')
    expect(selectSecret).toHaveBeenCalledWith('tower')
    await m.unmount()
  })

  it('the keycap shows with a mouse only, in the fold chip\'s U grey, line and letter alike', () => {
    const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.statchip--offer \.statchip__key \{ display: none; \}/)
    const rule = css.slice(css.indexOf('@media (hover: hover) and (pointer: fine) {\n  .statchip--offer .statchip__key {'))
    const body = rule.slice(0, rule.indexOf('}'))
    expect(body).toMatch(/display: inline-block;/)
    expect(body).toMatch(/border: 1px solid var\(--dim\);/)
    expect(body).toMatch(/color: var\(--dim\);/)
  })
})

// The scene's taps as the window hears them (hooks/__tests__/canvasTap.test.ts's fake).
type Fn = (e: Event) => void
class FakeWin {
  private ls: { type: string; fn: Fn; capture: boolean }[] = []
  addEventListener(type: string, fn: Fn, opts?: boolean | AddEventListenerOptions): void {
    this.ls.push({ type, fn, capture: typeof opts === 'object' ? !!opts.capture : !!opts })
  }
  removeEventListener(type: string, fn: Fn, opts?: boolean | EventListenerOptions): void {
    const capture = typeof opts === 'object' ? !!opts.capture : !!opts
    this.ls = this.ls.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture))
  }
  /** Capture listeners, then what the scene's own handler does (R3F, below the window), then bubbling ones. */
  dispatch(e: Event, scene?: () => void): void {
    for (const l of this.ls.filter((l) => l.type === e.type && l.capture)) l.fn(e)
    scene?.()
    for (const l of this.ls.filter((l) => l.type === e.type && !l.capture)) l.fn(e)
  }
  get listening(): number { return this.ls.length }
}
const canvas = { tagName: 'CANVAS', dataset: { scene: 'main' }, closest: () => null }
const button = { tagName: 'BUTTON', closest: () => null }
function ev(type: string, target: object, x = 100, y = 100, timeStamp = 0): Event {
  const e = new Event(type)
  Object.defineProperties(e, { target: { value: target }, clientX: { value: x }, clientY: { value: y }, timeStamp: { value: timeStamp }, isPrimary: { value: true } })
  return e
}
/** A press and lift on `target`, then its click, with `scene` as what the scene's handler does on that click. */
function tap(win: FakeWin, opts: { target?: object; moved?: number; heldMs?: number; scene?: () => void } = {}): void {
  const t = opts.target ?? canvas
  win.dispatch(ev('pointerdown', t, 100, 100, 0))
  win.dispatch(ev('pointerup', t, 100 + (opts.moved ?? 0), 100, opts.heldMs ?? 80))
  win.dispatch(ev('click', t, 100 + (opts.moved ?? 0), 100, (opts.heldMs ?? 80) + 5), opts.scene)
}

describe('what takes the chip away', () => {
  it('a tap on nothing, on a block or on one of the other kinds clears it', () => {
    const win = new FakeWin()
    const off = installShardOfferTaps(win as unknown as EventTarget)
    offerShard('tower', 'Tower')
    tap(win)
    expect(useShardOffer.getState().offer).toBeNull()
    offerShard('tower', 'Tower')
    // A message (or a chest, a door, a sound, a blueprint, an item, a seed) opens its card on the click.
    tap(win, { scene: () => useShards.getState().selectSecret('note') })
    expect(useShardOffer.getState().offer).toBeNull()
    expect(selectSecret).toHaveBeenCalledWith('note')
    off()
    expect(win.listening).toBe(0)
  })

  it('a shard\'s tap keeps the chip, now for that shard, and it never blinks off in between', () => {
    const win = new FakeWin()
    const off = installShardOfferTaps(win as unknown as EventTarget)
    offerShard('tower', 'Tower')
    const seen: Array<string | null> = []
    const stop = useShardOffer.subscribe((s) => seen.push(s.offer?.key ?? null))
    tap(win, { scene: () => tapPlaced('arch') })
    expect(useShardOffer.getState().offer?.key).toBe('arch')
    // The same shard again changes nothing at all.
    tap(win, { scene: () => tapPlaced('arch') })
    expect(seen).toEqual(['arch'])
    stop()
    off()
  })

  it('a drag (the camera\'s), a long press, or a press on the HUD leaves it', () => {
    const win = new FakeWin()
    const off = installShardOfferTaps(win as unknown as EventTarget)
    offerShard('tower', 'Tower')
    tap(win, { moved: 40 })
    tap(win, { heldMs: 900 })
    tap(win, { target: button })
    expect(useShardOffer.getState().offer?.key).toBe('tower')
    off()
  })
})

describe('a chip for where you no longer are goes', () => {
  it('its shard no longer drawn (out of reach after a far landing, another plane): the scene tells it, and it goes', () => {
    offerShard('tower', 'Tower')
    setDrawnShards(['tower', 'hall'])
    expect(useShardOffer.getState().offer?.key).toBe('tower')
    setDrawnShards(['hall'])
    expect(useShardOffer.getState().offer).toBeNull()
  })

  function Watch(): null { useShardOfferWatch(); return null }

  it('a switch between MAIN and VIEW, to another identity, or into Cyberspace TV takes it away', async () => {
    const was = useCyberspace.getState()
    const tvWas = useTv.getState().on
    const m = await mount(createElement(Watch))
    try {
      offerShard('tower', 'Tower')
      await settled()
      expect(useShardOffer.getState().offer?.key).toBe('tower')
      useCyberspace.setState({ focus: { view: true } } as never)
      await settled()
      expect(useShardOffer.getState().offer).toBeNull()
      offerShard('tower', 'Tower')
      useCyberspace.setState({ identity: { ...was.identity, pubkey: 'f'.repeat(64) } } as never)
      await settled()
      expect(useShardOffer.getState().offer).toBeNull()
      offerShard('tower', 'Tower')
      useTv.setState({ on: true } as never)
      await settled()
      expect(useShardOffer.getState().offer).toBeNull()
    } finally {
      await m.unmount()
      useCyberspace.setState({ focus: was.focus, identity: was.identity } as never)
      useTv.setState({ on: tvWas } as never)
    }
  })
})

describe('No HUD', () => {
  it('No HUD gives way while a shard is offered, so its chip shows, and comes back once the chip is gone', () => {
    const scene = { on: true, menuOpen: false, menuReachable: true, guided: false, task: false, elsewhere: false, waiting: false }
    expect(noHudApplies(scene)).toBe(true)
    expect(noHudApplies({ ...scene, waiting: true })).toBe(false)
    const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8')
    expect(app).toMatch(/const shardOffered = useShardOffer\(\(s\) => s\.offer !== null\)/)
    expect(app).toMatch(/waiting: chipStops \|\| noticeUp \|\| shardOffered,/)
  })
})

describe('light', () => {
  it('the offer\'s module imports no store of the world', () => {
    const src = readFileSync(new URL('../shardOffer.ts', import.meta.url), 'utf8')
    const imports = [...src.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1])
    expect(imports.sort()).toEqual(['../hooks/useCanvasTap', 'zustand'])
    const tap = readFileSync(new URL('../../hooks/useCanvasTap.ts', import.meta.url), 'utf8')
    expect([...tap.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]).sort()).toEqual(['../scene/sceneCanvas', 'react'])
  })
})
