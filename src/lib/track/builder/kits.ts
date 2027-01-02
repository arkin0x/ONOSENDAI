/**
 * kits.ts - the track builder's two kits and their palettes (owner, 2027-01-01: "a starting line piece when you say you
 * want to build a track, and then you basically just get a palette and it lines up where the next track goes
 * automatically"). LOCAL ONLY, behind a preview's `?trackbuilder=1` (flag.ts): nothing here is published.
 *
 * | Kit | Pieces | Start |
 * |---|---|---|
 * | hornet | the Cyber Hornet's kit (lib/track/pieces.ts, a 24 wide road) and its single-part show-off pieces (showoff.ts) | START / FINISH GATE |
 * | hover | UNDERTOW's channels (lib/track/hoverKit.ts, a 48 wide floor with walls 32 high) | START / FINISH GATE 48 |
 * | glass | the GLASS TUBES set for the Cyber Hornet (lib/track/glassTubes.ts): one glass ring 40 across, ridden inside, outside or both, every piece laid at any roll round the ring's axis (ROLL) | GLASS GATE |
 *
 * Every piece meets the next at its kit's one connector, so the palette lists every piece of a kit. A few basic ones
 * the kits lacked are added here for the builder (builder-only, never in a course of their own): a flat SWEEPER 256,
 * a dip for the Hornet, a ramp, a hairpin and strips for the channels, and the SHORT group, the adjusters: short
 * straights and small sideways and upward jogs for closing a loop by hand. The exact closer is FIT (build.ts): a
 * straight or a smooth S worked out to the hundred-thousandth of a gibson.
 */

import { ARC, ST, addPieces, grow, pieceDef, pieceFrames, smooth, type PieceDef, type Section } from '../pieces'
import { HV_CANYON, HV_GROW, HV_HALF, HV_WALL } from '../hoverKit'
import type { CourseStep } from '../course'
import '../showoff'
import './hoverPieces'
import { GT_R, ringSec } from '../glassTubes'

export type KitId = 'hornet' | 'hover' | 'glass'
export type GroupId = 'road' | 'turns' | 'updown' | 'hills' | 'stunts' | 'open' | 'walls' | 'marks' | 'short'

/** The groups in palette order, and the word each shows. */
export const GROUPS: ReadonlyArray<{ id: GroupId; name: string }> = [
  { id: 'road', name: 'ROAD' },
  { id: 'turns', name: 'TURNS' },
  { id: 'updown', name: 'UP/DOWN' },
  { id: 'hills', name: 'HILLS' },
  { id: 'stunts', name: 'STUNTS' },
  { id: 'open', name: 'OPEN' },
  { id: 'walls', name: 'WALLS' },
  { id: 'marks', name: 'MARKS' },
  { id: 'short', name: 'SHORT' },
]

const sm2 = smooth.sm2

// ---------------------------------------------------------------- builder-only pieces

/** A floor that dips and rises again over a crest, level at both ends (hoverKit.ts's dip, at the Hornet's size). */
const dipCrest = (len: number, depth: number): PieceDef['path'] => ({ kind: 'func', f: (t) => [0, (-depth * Math.sin(2 * Math.PI * t) * (1 - Math.cos(2 * Math.PI * t))) / 2, len * t] })
/** A smooth step sideways (left, +x is right) and or up over `len`, level and square at both ends. */
const jog = (len: number, left: number, up: number): PieceDef['path'] => ({ kind: 'func', f: (t) => [-left * sm2(t), up * sm2(t), len * t] })

/** The channel's connector: the floor and both 32 walls (hoverKit.ts). */
export const channel = (): Partial<Section> => ({ aL: HV_HALF, aR: HV_HALF, rL: HV_WALL.r, rR: HV_WALL.r, lL: HV_WALL.l, lR: HV_WALL.l, tL: 90, tR: 90 })
const canyon = (s: number, L: number): Partial<Section> => {
  const k = grow(HV_GROW)(s, L)
  const r = HV_WALL.r + (HV_CANYON.r - HV_WALL.r) * k, l = HV_WALL.l + (HV_CANYON.l - HV_WALL.l) * k
  return { aL: HV_HALF, aR: HV_HALF, rL: r, rR: r, lL: l, lR: l, tL: 90, tR: 90 }
}

export const BUILDER_PIECES: readonly PieceDef[] = [
  { id: 'ST-8', name: 'STRAIGHT 8', path: ST(8) },
  { id: 'ST-16', name: 'STRAIGHT 16', path: ST(16) },
  { id: 'ST-32', name: 'STRAIGHT 32', path: ST(32) },
  { id: 'CV-256-90', name: 'SWEEPER 256', path: ARC(256, 90) },
  { id: 'DIP-384', name: 'DIP AND CREST', path: dipCrest(384, 24) },
  { id: 'JOG-8', name: 'JOG 8', path: jog(64, 8, 0) },
  { id: 'JOG-16', name: 'JOG 16', path: jog(128, 16, 0) },
  { id: 'RISE-8', name: 'RISE 8', path: jog(128, 0, 8) },
  { id: 'HV-ST-64', name: 'CHANNEL 64', path: ST(64), sec: channel, wallLines: 'LR' },
  { id: 'HV-ST-128', name: 'CHANNEL 128', path: ST(128), sec: channel, wallLines: 'LR' },
  { id: 'HV-ST-512', name: 'CHANNEL 512', path: ST(512), sec: channel, wallLines: 'LR' },
  { id: 'HV-HP-128', name: 'HAIRPIN 128', path: ARC(128, 180), sec: canyon, wallLines: 'LR' },
  { id: 'HV-RAMP-64', name: 'RAMP 64', path: jog(512, 0, 64), sec: channel, wallLines: 'LR' },
  { id: 'HV-JOG-32', name: 'JOG 32', path: jog(256, 32, 0), sec: channel, wallLines: 'LR' },
  { id: 'HV-RISE-16', name: 'RISE 16', path: jog(256, 0, 16), sec: channel, wallLines: 'LR' },
  { id: 'HV-BOOST', name: 'BOOST PAD', path: ST(128), strip: 'boost', sec: channel },
  { id: 'HV-PACE', name: 'PACE STRIP', path: ST(256), strip: 'pace', sec: channel },
]
addPieces(BUILDER_PIECES)

// ---------------------------------------------------------------- the palettes

/** One thing in a palette: a piece, or a set laid as one (a kicker, its gap and its landing). */
export interface PaletteItem {
  id: string
  name: string
  group: GroupId
  /** What it lays, forward and unmirrored. */
  parts: readonly CourseStep[]
  /** It may be laid turned round (both its ends are connectors). */
  flip: boolean
  /** Its right-hand twin differs from it (a curve, a wall on one side, a twist). */
  mirror: boolean
  /** The close search may use it (straights, turns, banks, jogs: not stunts, jumps or marks). */
  closer: boolean
  /** Whose connector each end is (laid forward), where it is not its kit's own: the adapters between the two kits. */
  conn?: { in: KitId; out: KitId }
  /** Nothing follows it: its far end is not a connector (the on-ramp's blade). */
  end?: boolean
  /** It may be laid rolled round the glass ring's axis (ROLL): a glass tube meeting a glass tube. */
  roll?: boolean
}

/** Which kit's connector an item meets at its entry and leaves at its exit, laid turned round or not, in kit `kit`'s palette. */
export function itemConn(item: PaletteItem, kit: KitId, flip = false): { in: KitId; out: KitId } {
  const c = item.conn ?? { in: kit, out: kit }
  return flip && item.flip ? { in: c.out, out: c.in } : c
}

export interface BuilderKit {
  id: KitId
  name: string
  /** The start piece, laid first and kept. */
  start: string
  /** Where you stand on the start piece when the track is laid, gibsons along it. */
  startS: number
  /** FIT's section (its connector) and its limits: the shortest, and how far across and up it may move per gibson along. */
  fit: { sec?: () => Partial<Section>; wallLines?: PieceDef['wallLines']; glassTube?: PieceDef['glassTube']; min: number; max: number; across: number; up: number }
  /** Its connector is the glass ring (GT_R round the axis over the floor): it meets the start at any roll, so a close ignores the roll. */
  ring?: number
  /** How near the start the open end must come for the builder to show whether it closes, gibsons. */
  near: number
  /** The road's half width, for the builder's marks. */
  half: number
  items: readonly PaletteItem[]
}

const SECTION_KEYS = ['aL', 'aR', 'lL', 'lR', 'rL', 'rR', 'tL', 'tR'] as const

/** Whether a piece is its own mirror image: its line, way and up never leave the middle plane, and its section is the same both sides. */
export function mirrorSymmetric(def: PieceDef): boolean {
  if (def.bank || def.shift) return false
  const f = pieceFrames(def)
  for (let i = 0; i < f.n; i++) {
    if (Math.abs(f.p[i * 3]) > 1e-6 || Math.abs(f.T[i * 3]) > 1e-6 || Math.abs(f.U[i * 3]) > 1e-6) return false
    const o = i * 9
    for (let k = 0; k < SECTION_KEYS.length; k += 2) if (Math.abs(f.sec[o + k] - f.sec[o + k + 1]) > 1e-9) return false
  }
  return true
}

type Row = [id: string, group: GroupId, closer?: boolean]
function itemsOf(rows: readonly Row[]): PaletteItem[] {
  return rows.map(([id, group, closer]) => {
    const def = pieceDef(id)
    const bothEnds = def.ends === undefined
    const item: PaletteItem = { id, name: def.name, group, parts: [{ id }], flip: bothEnds, mirror: !mirrorSymmetric(def), closer: !!closer && bothEnds }
    if (def.glassTube) item.roll = true
    return item
  })
}

const HORNET_ROWS: readonly Row[] = [
  ['ST-64', 'road', true], ['ST-128', 'road', true], ['ST-256', 'road', true], ['ST-512', 'road', true],
  ['CV-64-90', 'turns', true], ['CV-128-45', 'turns', true], ['CV-128-90', 'turns', true], ['CV-256-45', 'turns', true], ['CV-256-90', 'turns', true],
  ['CV-32-180', 'turns', true], ['BK-64-180', 'turns', true], ['BK-128-90', 'turns', true], ['BK-256-90', 'turns', true], ['SB-32', 'turns', true], ['SB-96', 'turns', true],
  ['RAMP-32', 'hills', true], ['DIP-384', 'hills'],
  ['LOOP-48', 'stunts'], ['LOOP-96', 'stunts'], ['CORK', 'stunts'], ['TWIST-90', 'stunts'], ['TWIST-180', 'stunts'], ['TWIST-360', 'stunts'],
  ['SPIRE-128', 'stunts'], ['SPIRE-256', 'stunts'], ['BRINK', 'stunts'], ['COVE', 'stunts'], ['OVERHANG-128', 'stunts'], ['ROLL-180', 'stunts'],
  ['WALL', 'walls'], ['PIPE', 'walls'], ['TUN', 'walls'], ['TUN-BEND', 'walls'], ['BARREL', 'walls'], ['BARREL-BEND', 'walls'], ['BORE', 'walls'],
  ['BOOST', 'marks'], ['PACE', 'marks'], ['CHECK', 'marks'],
  ['ST-8', 'short', true], ['ST-16', 'short', true], ['ST-32', 'short', true], ['JOG-8', 'short', true], ['JOG-16', 'short', true], ['RISE-8', 'short', true],
]

/** THE MERIDIAN's jump (lib/track/course.ts): KICKER 10, 16 of air, the flat landing. Laid as one, never turned round. */
const HORNET_JUMP: PaletteItem = { id: 'JUMP-10', name: 'JUMP 10', group: 'hills', parts: [{ id: 'KICK-10' }, { gap: 16 }, { id: 'LAND-FLAT' }], flip: false, mirror: false, closer: false }

const HOVER_ROWS: readonly Row[] = [
  ['HV-ST-256', 'road', true], ['HV-ST-512', 'road', true], ['HV-ST-1024', 'road', true], ['HV-CANYON-512', 'road'], ['HV-SLOT-512', 'road'],
  ['HV-ROAD-256', 'road'], ['HV-ROAD-512', 'road'], ['HV-ROAD-1024', 'road'],
  ['HV-SW-512-45', 'turns', true], ['HV-SW-512-90', 'turns', true], ['HV-CN-256-90', 'turns', true], ['HV-HP-128', 'turns', true], ['HV-S-512', 'turns', true],
  ['HV-BANK-512-45', 'turns'], ['HV-BANK-512-90', 'turns'],
  ['HV-RAMP-64', 'hills', true], ['HV-DIP-768', 'hills'], ['HV-WAVE-768', 'hills'], ['HV-FALL-512', 'hills'],
  ['HV-CORK-1024', 'stunts'],
  ['HV-HALFPIPE-512', 'walls'], ['HV-PIPE-512', 'walls'], ['HV-PIPE-512-45', 'walls'],
  ['HV-BOOST', 'marks'], ['HV-PACE', 'marks'], ['HV-CHECK', 'marks'],
  ['HV-ST-64', 'short', true], ['HV-ST-128', 'short', true], ['HV-JOG-32', 'short', true], ['HV-RISE-16', 'short', true],
]

/** The hovercraft's two jump sets (TRACK-KIT section 1, Jumps), each laid as one, level, never turned round. */
const HOVER_JUMPS: readonly PaletteItem[] = [
  { id: 'LEAP', name: 'THE LEAP', group: 'hills', parts: [{ id: 'HV-KICK-6' }, { gap: 48 }, { id: 'HV-LAND-512' }], flip: false, mirror: false, closer: false },
  { id: 'CROOKED', name: 'CROOKED LEAP', group: 'hills', parts: [{ id: 'HV-KICK-6' }, { gap: 48 }, { id: 'HV-LAND-BEND' }], flip: false, mirror: true, closer: false },
  { id: 'SKIP', name: 'THE SKIP', group: 'hills', parts: [{ id: 'HV-KICK-4' }, { gap: 32 }, { id: 'HV-LAND-384' }], flip: false, mirror: false, closer: false },
]
/** The joins between the kits (TRACK-KIT section 3): the one adapter, laid each way. After it the other kit's palette shows. */
const TO_HOVER: PaletteItem = { id: 'ADAPT-24-48', name: 'ADAPTER 24 TO 48', group: 'marks', parts: [{ id: 'HV-ADAPT' }], flip: false, mirror: false, closer: false, conn: { in: 'hornet', out: 'hover' } }
const TO_HORNET: PaletteItem = { id: 'ADAPT-48-24', name: 'ADAPTER 48 TO 24', group: 'marks', parts: [{ id: 'HV-ADAPT', rev: true }], flip: false, mirror: false, closer: false, conn: { in: 'hover', out: 'hornet' } }
/** The end of a track that is not a loop: down to the ground, wide, thinned to a blade. */
const ON_RAMP: PaletteItem = { id: 'HV-ONRAMP', name: 'ON-RAMP', group: 'marks', parts: [{ id: 'HV-ONRAMP' }], flip: false, mirror: false, closer: false, end: true }

/**
 * THE GLASS TUBES (lib/track/glassTubes.ts), in palette order. The closers are the straights, the turns, the pitch bends
 * and the steps; the stunts, the open pieces and INSIDE OUT are laid by hand.
 */
const GLASS_ROWS: readonly Row[] = [
  ['GT-ST-64', 'road', true], ['GT-ST-128', 'road', true], ['GT-ST-256', 'road', true], ['GT-ST-512', 'road', true],
  ['GT-CV-64-90', 'turns', true], ['GT-CV-128-45', 'turns', true], ['GT-CV-128-90', 'turns', true], ['GT-CV-256-90', 'turns', true], ['GT-HP-64', 'turns', true], ['GT-S-48', 'turns', true],
  ['GT-UP-64-90', 'updown', true], ['GT-UP-128-45', 'updown', true], ['GT-UP-128-90', 'updown', true], ['GT-DN-64-90', 'updown', true], ['GT-DN-128-45', 'updown', true], ['GT-DN-128-90', 'updown', true], ['GT-RISE-48', 'updown', true],
  ['GT-DRAIN', 'stunts'], ['GT-LOOP-96', 'stunts'], ['GT-HELIX', 'stunts'], ['GT-CORK', 'stunts'], ['GT-TWIST-90', 'stunts'], ['GT-TWIST-180', 'stunts'], ['GT-TWIST-360', 'stunts'],
  ['GT-INOUT', 'open'], ['GT-OPEN', 'open'], ['GT-CH-128', 'open'], ['GT-CH-CV-128', 'open'], ['GT-KEEL', 'open'], ['GT-ARCH-128', 'open'],
  ['GT-BOOST', 'marks'], ['GT-CHECK', 'marks'],
  ['GT-ST-8', 'short', true], ['GT-ST-16', 'short', true], ['GT-ST-32', 'short', true], ['GT-JOG-8', 'short', true], ['GT-RISE-8', 'short', true],
]
/** The Hornet's road and the glass ring, joined by ROAD TO TUBE each way. */
const TO_GLASS: PaletteItem = { id: 'ADAPT-ROAD-TUBE', name: 'ROAD TO TUBE', group: 'marks', parts: [{ id: 'GT-ADAPT' }], flip: false, mirror: false, closer: false, conn: { in: 'hornet', out: 'glass' } }
const FROM_GLASS: PaletteItem = { id: 'ADAPT-TUBE-ROAD', name: 'TUBE TO ROAD', group: 'marks', parts: [{ id: 'GT-ADAPT', rev: true }], flip: false, mirror: false, closer: false, conn: { in: 'glass', out: 'hornet' }, roll: true }

const glassItems = (): PaletteItem[] => {
  const items = itemsOf(GLASS_ROWS)
  items.splice(items.findIndex((q) => q.id === 'GT-CHECK') + 1, 0, FROM_GLASS)
  return items
}

const hoverItems = (): PaletteItem[] => {
  const items = itemsOf(HOVER_ROWS)
  items.splice(items.findIndex((q) => q.id === 'HV-FALL-512') + 1, 0, ...HOVER_JUMPS)
  items.splice(items.findIndex((q) => q.id === 'HV-CHECK') + 1, 0, TO_HORNET, ON_RAMP)
  return items
}

const hornetItems = (): PaletteItem[] => {
  const items = itemsOf(HORNET_ROWS)
  items.splice(items.findIndex((q) => q.id === 'DIP-384') + 1, 0, HORNET_JUMP)
  items.splice(items.findIndex((q) => q.id === 'CHECK') + 1, 0, TO_HOVER, TO_GLASS)
  return items
}

let kits: Record<KitId, BuilderKit> | null = null
/** The kits, made once (each piece's frames are worked out to tell a twin from its own image). */
export function builderKits(): Record<KitId, BuilderKit> {
  return (kits ??= {
    hornet: {
      id: 'hornet', name: 'CYBER HORNET', start: 'GATE', startS: 40, near: 768, half: 12,
      fit: { min: 24, max: 2048, across: 0.5, up: 0.25 },
      items: hornetItems(),
    },
    hover: {
      id: 'hover', name: 'UNDERTOW', start: 'HV-GATE', startS: 40, near: 1536, half: 24,
      fit: { sec: channel, wallLines: 'LR', min: 64, max: 4096, across: 0.5, up: 0.25 },
      items: hoverItems(),
    },
    glass: {
      id: 'glass', name: 'GLASS TUBES', start: 'GT-GATE', startS: 40, near: 768, half: 20, ring: GT_R,
      fit: { sec: ringSec, glassTube: { faces: 'both' }, min: 16, max: 2048, across: 0.5, up: 0.25 },
      items: glassItems(),
    },
  })
}

/** Every kit's id, in the order the builder offers them. */
export const KIT_IDS: readonly KitId[] = ['hornet', 'hover', 'glass']

export const builderKit = (id: KitId): BuilderKit => builderKits()[id]
export const isKit = (v: unknown): v is KitId => v === 'hornet' || v === 'hover' || v === 'glass'

/** A palette item of a kit by its id, or of another kit (laid past an adapter), or undefined. */
export function paletteItem(kit: KitId, id: string): PaletteItem | undefined {
  for (const k of [kit, ...KIT_IDS.filter((q) => q !== kit)]) { const it = builderKit(k).items.find((q) => q.id === id); if (it) return it }
  return undefined
}
/** The kit whose palette an item is in (its own kit's first). */
export const itemKit = (kit: KitId, id: string): KitId => [kit, ...KIT_IDS.filter((q) => q !== kit)].find((k) => builderKit(k).items.some((q) => q.id === id)) ?? kit

/** The rolls ROLL steps through, degrees to the right. */
export const ROLLS: readonly number[] = [0, 45, 90, 135, 180, 225, 270, 315]

/** What an item lays, turned round (`flip`), mirrored (`mirror`) and rolled round the glass ring (`roll` degrees), as course steps. */
export function itemSteps(item: PaletteItem, flip: boolean, mirror: boolean, roll = 0): CourseStep[] {
  const f = flip && item.flip, m = mirror && item.mirror, r = item.roll && roll ? roll : 0
  return item.parts.map((q, i) => ('gap' in q ? q : { id: q.id, ...(f !== !!q.rev ? { rev: true } : {}), ...(m ? { m: true } : {}), ...(r && i === 0 ? { roll: r } : {}) }))
}
