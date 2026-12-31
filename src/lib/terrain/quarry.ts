/**
 * quarry.ts - the Quarry Charge's rules, without the app (DECK-0010 §8.6;
 * owner, 2026-11-27):
 *
 * - Placed like a block, it arms with a fuse of FUSE_MS (10 seconds; owner,
 *   2026-11-28: "lets set a 10 second fuse on them"): the seconds count down
 *   over it the whole way, it blinks and beeps once a second, then faster and
 *   faster through the last FUSE_FINAL_MS.
 * - Then it blasts the BLAST_SIDE by BLAST_SIDE by BLAST_SIDE cells centred
 *   on its own cell (blastCells), as mining those cells would (store/
 *   useTerrain.ts blast): your own layer only, the reach and the chunks you
 *   can build in respected, published like mining.
 * - Quarry Charge+ (owner, 2026-12-24) is the same with a box of 15, centred
 *   on it too: 7 cells on each side of every axis (owner, 2026-12-24: "a 14
 *   by 14 by 14 area can't be centered on the quarry charge +").
 * - Each block it takes that mining would have carried becomes a drop: a
 *   small floating copy of the block in its own cell, for DROP_LIFE_MS, kept
 *   on this device only (never published), fading out over its last
 *   DROP_FADE_MS. Walking into its cell collects it, and so does coming
 *   within HOME_RADIUS of it: it flies to you (owner, 2026-11-28: "we need
 *   the floating collectible blocks to heat seek the player within 7
 *   gibsons"; flightMs and flightShare).
 *
 * Drops are kept by their cell in cyberspace (whole gibsons, as decimal
 * strings) and their plane, so they survive the field moving its origin and a
 * reload, and by the wall clock (Date.now()) for when they evaporate.
 *
 * Pure: nothing here reads a store or three.
 */

export type Cell = [number, number, number]

/* ---- The charge's feel. The owner tunes these to taste (2026-11-27). ---- */
/** The fuse, in milliseconds: from placing to the blast. */
export const FUSE_MS = 10_000
/** The fuse's last stretch, in milliseconds: the beeps and the blinking quicken through it to the blast. */
export const FUSE_FINAL_MS = 3000
/** The blast's box: this many cells on every axis, centred on the charge. */
export const BLAST_SIDE = 7
/** Quarry Charge+'s, centred on it as well. */
export const PLUS_BLAST_SIDE = 15
/** How long a drop floats before it evaporates, in milliseconds. */
export const DROP_LIFE_MS = 10 * 60 * 1000
/** Over how much of the end of its life a drop fades out, in milliseconds. */
export const DROP_FADE_MS = 5000
/**
 * A drop's side, in blocks: what is drawn alone, never how near it must be to be gathered (owner, 2026-12-29, round 10:
 * "make the little floating blocks even smaller too, because they frequently obscure what's behind them"; 60% of the
 * 0.34 they were, the coordinator's call, the owner may tune it).
 */
export const DROP_SIZE = 0.2
/** How near a drop must be to fly to you, in gibsons (blocks), from its middle to your body's (owner, 2026-11-28). */
export const HOME_RADIUS = 7
/** A drop's flight: it speeds up at this many gibsons a second, every second, to at most HOME_MAX_SPEED gibsons a second. */
export const HOME_ACCEL = 30
export const HOME_MAX_SPEED = 14
/** The most a drop waits before it sets off, in milliseconds: the nearer go first, with a little chance in it, so a cloud streams in. */
export const HOME_STAGGER_MS = 420
/** With reduced motion a drop does not fly: it fades where it is over this many milliseconds, then is carried. */
export const HOME_REDUCED_MS = 160
/* ---- end of the owner's tuning ---- */

/** The two charges: Quarry Charge, and Quarry Charge+. */
export type ChargeKind = 'charge' | 'plus'
/** A blast's box: how many cells on every axis, an odd number, centred on its charge's own cell. */
export interface BlastBox { side: number }
const CHARGE_BOX: BlastBox = { side: BLAST_SIDE }
const PLUS_BOX: BlastBox = { side: PLUS_BLAST_SIDE }
export const boxOf = (c: { kind?: ChargeKind }): BlastBox => (c.kind === 'plus' ? PLUS_BOX : CHARGE_BOX)

/** How many cells a box reaches below and above its charge's own cell on one axis: the same both ways. */
function spans({ side }: BlastBox, _axis: 0 | 1 | 2): [number, number] {
  const half = Math.floor(side / 2)
  return [half, half]
}

/** Every cell the blast of a charge at `centre` reaches, the centre's own first. */
export function blastCells(centre: readonly [number, number, number], box: BlastBox = CHARGE_BOX): Cell[] {
  const out: Cell[] = [[centre[0], centre[1], centre[2]]]
  const [x0, x1] = spans(box, 0), [y0, y1] = spans(box, 1), [z0, z1] = spans(box, 2)
  for (let dy = -y0; dy <= y1; dy++) for (let dz = -z0; dz <= z1; dz++) for (let dx = -x0; dx <= x1; dx++) {
    if (dx || dy || dz) out.push([centre[0] + dx, centre[1] + dy, centre[2] + dz])
  }
  return out
}

/** The middle of a blast's box, for a charge in the cell `centre`. */
export const blastMiddle = (centre: readonly [number, number, number], box: BlastBox): [number, number, number] =>
  [0, 1, 2].map((a) => { const [lo, hi] = spans(box, a as 0 | 1 | 2); return centre[a] + 0.5 + (hi - lo) / 2 }) as [number, number, number]

/** A place in cyberspace in whole gibsons, and its plane. */
export interface Spot { x: bigint; y: bigint; z: bigint; plane: number }

/** The corner (base) of the chunk holding a whole-gibson coordinate on one axis: chunks are 32 a side. */
const chunkFloor = (v: bigint): bigint => v - (((v % 32n) + 32n) % 32n)

/**
 * The chunks the blast of a charge at `centre` reaches, by their base: the box's chunks, 1 to 8 of them. Its chunks stay
 * loaded while it burns (store/useTerrain.ts syncOnce), wherever you go.
 */
export function blastChunkBases(centre: Spot, box: BlastBox = CHARGE_BOX): Spot[] {
  const axis = (v: bigint, a: 0 | 1 | 2): bigint[] => { const [l, h] = spans(box, a); const lo = chunkFloor(v - BigInt(l)), hi = chunkFloor(v + BigInt(h)); return lo === hi ? [lo] : [lo, hi] }
  const out: Spot[] = []
  for (const y of axis(centre.y, 1)) for (const z of axis(centre.z, 2)) for (const x of axis(centre.x, 0)) out.push({ x, y, z, plane: centre.plane })
  return out
}

/**
 * When the fuse beeps, in milliseconds from the moment it is placed: once a
 * second, with the countdown, until its last FUSE_FINAL_MS, then quicker and
 * quicker, the last one just before the blast. A fuse no longer than
 * FUSE_FINAL_MS is all quickening.
 */
export function beepTimes(fuseMs: number = FUSE_MS): number[] {
  const out: number[] = []
  const calm = Math.max(0, fuseMs - FUSE_FINAL_MS)
  for (let t = 0; t < calm; t += 1000) out.push(t)
  const final = fuseMs - calm
  for (let t = calm; t < fuseMs - 40;) {
    out.push(t)
    const left = (fuseMs - t) / final
    t += 70 + 330 * left * left
  }
  return out
}

/** The beeps of a full fuse, worked out once (the scene blinks on them every frame). */
export const FUSE_BEEPS: readonly number[] = beepTimes()

/** How long the lamp stays lit at each beep, in milliseconds. */
export const BLINK_MS = 60

/** Whether the lamp is lit `ms` into the fuse: for BLINK_MS at each beep. No allocation: the frame loop asks it. */
export function blinkLit(ms: number, beeps: readonly number[] = FUSE_BEEPS): boolean {
  if (ms < 0) return false
  for (let i = beeps.length - 1; i >= 0; i--) if (beeps[i] <= ms) return ms - beeps[i] < BLINK_MS
  return false
}

/** The whole seconds left on the fuse, as the countdown shows them: 10, 9, ... 1, and 0 once it is over. */
export function secondsLeft(ms: number, fuseMs: number = FUSE_MS): number {
  return Math.max(0, Math.ceil((fuseMs - ms) / 1000))
}

/** One drop: the block it is, where it floats in cyberspace, and when it evaporates. */
export interface Drop {
  /** Its cell as `x,y,z,plane`, which is also how it is found. */
  key: string
  x: string
  y: string
  z: string
  plane: number
  /** The kind of block it gives (a carried id, 1 to 254). */
  id: number
  /** Date.now() when it evaporates. */
  expires: number
  /**
   * A preview test drop (a swarm strike on the preview's aiming WALL, store/useTerrain.ts strike): it floats and is
   * picked up as any other, but carries nothing and is never kept on the device (review of #1301, H1 and H2). A grant
   * strike on the ground makes ordinary drops (owner, 2026-12-17).
   */
  test?: boolean
  /** Out of natural ground, by Salvage or a Quarry Charge: it counts toward the next Salvage recipe when picked up (lib/salvage/salvage.ts). */
  salvaged?: true
  /** How many blocks it stands for, all of its kind (packDrops, joinDrops); absent for one. */
  n?: number
  /** For one that stands for several: the cells of those `salvaged`, as offsets from its own, three numbers each. */
  cells?: number[]
}

/** How many blocks a drop stands for. */
export const dropBlocks = (d: Pick<Drop, 'n'>): number => d.n ?? 1

/** The cells of a drop's blocks that count toward the next Salvage recipe, where each was. */
export function salvagedCells(d: Drop): Array<{ x: string; y: string; z: string; plane: number }> {
  if (!d.cells) return d.salvaged ? [d] : []
  const x = BigInt(d.x), y = BigInt(d.y), z = BigInt(d.z)
  const out: Array<{ x: string; y: string; z: string; plane: number }> = []
  for (let i = 0; i < d.cells.length; i += 3) out.push({ x: `${x + BigInt(d.cells[i])}`, y: `${y + BigInt(d.cells[i + 1])}`, z: `${z + BigInt(d.cells[i + 2])}`, plane: d.plane })
  return out
}

/** The most one smash floats: as many as a Quarry Charge can leave. More blocks than that share their drops. */
export const DROPS_MOST = BLAST_SIDE ** 3
/** How near a smash's middle a drop already floating must be for its blocks to join it, in gibsons on each axis. */
export const JOIN_REACH = 16

/**
 * A smash's blocks as drops (`at` in cells from `origin`, `carry` the kind each gives), at most `most` of them: a block
 * each when they fit, else each drop stands for several of its kind that were near it, with their count. Every kind
 * has at least one, and its share of the rest.
 */
export function packDrops(blocks: ReadonlyArray<{ at: readonly [number, number, number]; carry: number; salvaged: boolean }>, origin: { x: bigint; y: bigint; z: bigint }, plane: number, now: number, most = DROPS_MOST): Drop[] {
  const kinds = new Map<number, typeof blocks[number][]>()
  for (const b of blocks) { const l = kinds.get(b.carry); if (l) l.push(b); else kinds.set(b.carry, [b]) }
  const out: Drop[] = []
  const spare = Math.max(0, most - kinds.size)
  for (const [id, list] of kinds) {
    const drops = blocks.length <= most ? list.length : 1 + Math.floor(((list.length - 1) * spare) / (blocks.length - kinds.size))
    for (let i = 0; i < drops; i++) {
      const from = Math.floor((i * list.length) / drops), to = Math.floor(((i + 1) * list.length) / drops)
      const host = list[(from + to) >> 1].at
      const d = makeDrop(origin.x + BigInt(host[0]), origin.y + BigInt(host[1]), origin.z + BigInt(host[2]), plane, id, now)
      if (to - from === 1) { if (list[from].salvaged) d.salvaged = true }
      else {
        d.n = to - from
        const cells: number[] = []
        for (let j = from; j < to; j++) if (list[j].salvaged) { const { at } = list[j]; cells.push(at[0] - host[0], at[1] - host[1], at[2] - host[2]) }
        if (cells.length) d.cells = cells
      }
      out.push(d)
    }
  }
  return out
}

/**
 * A blast's drops, and for each the places in `taken` of its blocks: a block each while no more than `most` float, else
 * each stands for a few of its kind that lay together, never from two chunks (the holes of one chunk are stored in one
 * step, and its drops with them: store/useQuarry.ts). Those `salvaged` count toward the next Salvage recipe once picked
 * up, as a smash's do (packDrops).
 */
export function blastDrops(taken: ReadonlyArray<{ at: readonly [number, number, number]; carry: number; salvaged?: boolean }>, origin: { x: bigint; y: bigint; z: bigint }, plane: number, now: number, most = DROPS_MOST): { drops: Drop[]; blocks: number[][] } {
  const out: { drops: Drop[]; blocks: number[][] } = { drops: [], blocks: [] }
  const put = (host: number, blocks: number[]): void => {
    const { at, carry } = taken[host]
    const d = makeDrop(origin.x + BigInt(at[0]), origin.y + BigInt(at[1]), origin.z + BigInt(at[2]), plane, carry, now)
    if (blocks.length > 1) {
      d.n = blocks.length
      // Those that count toward the next Salvage recipe, where each was (Drop.cells).
      const cells: number[] = []
      for (const i of blocks) if (taken[i].salvaged) { const b = taken[i].at; cells.push(b[0] - at[0], b[1] - at[1], b[2] - at[2]) }
      if (cells.length) d.cells = cells
    } else if (taken[host].salvaged) d.salvaged = true
    out.drops.push(d)
    out.blocks.push(blocks)
  }
  const carried = taken.flatMap((t, i) => (t.carry > 0 ? [i] : []))
  if (carried.length <= most) { for (const i of carried) put(i, [i]); return out }
  const groups = new Map<string, number[]>()
  for (const i of carried) {
    const { at: [x, y, z], carry } = taken[i]
    const k = `${Math.floor(x / 32)},${Math.floor(y / 32)},${Math.floor(z / 32)},${carry}`
    const l = groups.get(k)
    if (l) l.push(i); else groups.set(k, [i])
  }
  // Two by two by two together, so a run of them is a lump, not a line.
  const lump = (i: number): number[] => { const { at: [x, y, z] } = taken[i]; return [Math.floor(y / 2), Math.floor(z / 2), Math.floor(x / 2)] }
  const spare = Math.max(0, most - groups.size)
  for (const list of groups.values()) {
    const sorted = list.map((i) => ({ i, k: lump(i) })).sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2]).map((o) => o.i)
    const drops = 1 + Math.floor(((sorted.length - 1) * spare) / Math.max(1, carried.length - groups.size))
    for (let d = 0; d < drops; d++) {
      const blocks = sorted.slice(Math.floor((d * sorted.length) / drops), Math.floor(((d + 1) * sorted.length) / drops))
      put(blocks[blocks.length >> 1], blocks)
    }
  }
  return out
}

/** `d` with the blocks of `more` (its kind) in it too, evaporating at `expires`: every count and every counted cell kept. */
export function joinDrops(d: Drop, more: readonly Drop[], expires: number): Drop {
  let n = dropBlocks(d)
  const cells = d.cells ? [...d.cells] : d.salvaged ? [0, 0, 0] : []
  const x = BigInt(d.x), y = BigInt(d.y), z = BigInt(d.z)
  for (const m of more) {
    n += dropBlocks(m)
    const own = m.cells ?? (m.salvaged ? [0, 0, 0] : [])
    if (!own.length) continue
    const dx = Number(BigInt(m.x) - x), dy = Number(BigInt(m.y) - y), dz = Number(BigInt(m.z) - z)
    for (let i = 0; i < own.length; i += 3) cells.push(own[i] + dx, own[i + 1] + dy, own[i + 2] + dz)
  }
  return { key: d.key, x: d.x, y: d.y, z: d.z, plane: d.plane, id: d.id, expires, n, ...(cells.length ? { cells } : {}) }
}

/** Blocks that join a drop already floating: `was` becomes itself with `more` in it, evaporating at `expires`. */
export interface DropJoin { was: Drop; more: Drop[]; expires: number }

/**
 * A smash's drops where others float (`near`): new ones while no more than `most` float there in all, the rest joined
 * to what floats, of their own kind. One joined floats its ten minutes again. A kind with nothing there to join keeps
 * one drop of its own.
 */
export function joinNear(fresh: readonly Drop[], near: readonly Drop[], most = DROPS_MOST, rand: () => number = Math.random): { add: Drop[]; joins: DropJoin[] } {
  let over = near.length + fresh.length - most
  if (over <= 0 || !near.length || !fresh.length) return { add: [...fresh], joins: [] }
  // One a cell and kind, so two joined in one moment never share a row (terrainDb.ts dropRowKey).
  const hosts = new Map<number, Map<string, DropJoin>>()
  for (const d of near) {
    let l = hosts.get(d.id)
    if (!l) hosts.set(d.id, (l = new Map()))
    if (!l.has(d.key)) l.set(d.key, { was: d, more: [], expires: 0 })
  }
  const lists = new Map([...hosts].map(([id, m]) => [id, [...m.values()]] as const))
  const own = new Map<number, Drop[]>()
  const add: Drop[] = []
  // In no order, so the ones that stay are spread over the smash.
  const order = [...fresh]
  for (let i = order.length - 1; i > 0; i--) { const j = Math.min(i, Math.floor(rand() * (i + 1))); [order[i], order[j]] = [order[j], order[i]] }
  const turn = new Map<number, number>()
  for (const d of order) {
    const list = lists.get(d.id)
    if (over > 0 && list) {
      const at = turn.get(d.id) ?? 0
      turn.set(d.id, at + 1)
      const j = list[at % list.length]
      j.more.push(d)
      // A moment before the new ones, so a new drop in the same cell keeps a row of its own.
      j.expires = Math.max(j.expires, j.was.expires, d.expires - 1)
      over--
      continue
    }
    const l = own.get(d.id)
    if (l) l.push(d)
    else own.set(d.id, [d])
  }
  // Kinds with nothing to join: as few of their own as it takes.
  for (const l of own.values()) {
    const keep = Math.max(1, l.length - Math.max(0, over))
    over -= l.length - keep
    const extra: Drop[][] = Array.from({ length: keep }, () => [])
    for (let i = keep; i < l.length; i++) extra[i % keep].push(l[i])
    for (let i = 0; i < keep; i++) add.push(extra[i].length ? joinDrops(l[i], extra[i], l[i].expires) : l[i])
  }
  return { add, joins: [...lists.values()].flat().filter((j) => j.more.length > 0) }
}

/** A cell's key: where a drop floats, and where a body is. */
export const cellKey = (x: bigint, y: bigint, z: bigint, plane: number): string => `${x},${y},${z},${plane}`

/** A drop for block `id` in the cell at x, y, z (cyberspace gibsons), evaporating DROP_LIFE_MS after `now`. */
export function makeDrop(x: bigint, y: bigint, z: bigint, plane: number, id: number, now: number): Drop {
  return { key: cellKey(x, y, z, plane), x: x.toString(), y: y.toString(), z: z.toString(), plane, id, expires: now + DROP_LIFE_MS }
}

/** How much of a drop shows at `now`: whole until its last DROP_FADE_MS, then fading to nothing. */
export function dropLevel(expires: number, now: number): number {
  return Math.max(0, Math.min(1, (expires - now) / DROP_FADE_MS))
}

const INT = /^-?\d+$/

/** Drops read back from storage: well formed and not yet evaporated at `now`; anything else is left out. */
export function tidyDrops(v: unknown, now: number): Drop[] {
  if (!Array.isArray(v)) return []
  const out: Drop[] = []
  for (const d of v as Array<Partial<Drop> | null>) {
    if (!d || typeof d !== 'object') continue
    const { x, y, z, plane, id, expires } = d
    if (typeof x !== 'string' || typeof y !== 'string' || typeof z !== 'string' || !INT.test(x) || !INT.test(y) || !INT.test(z)) continue
    if ((plane !== 0 && plane !== 1) || !Number.isInteger(id) || (id as number) < 1 || (id as number) > 254) continue
    if (typeof expires !== 'number' || !Number.isFinite(expires) || expires <= now || expires > now + DROP_LIFE_MS) continue
    const n = Number.isSafeInteger(d.n) && (d.n as number) > 1 ? (d.n as number) : 1
    const cells = Array.isArray(d.cells) && d.cells.length > 0 && d.cells.length % 3 === 0 && d.cells.length <= 3 * n && d.cells.every((c) => Number.isSafeInteger(c)) ? d.cells : null
    out.push({ key: cellKey(BigInt(x), BigInt(y), BigInt(z), plane), x, y, z, plane, id: id as number, expires, ...(d.salvaged === true ? { salvaged: true as const } : {}), ...(n > 1 ? { n } : {}), ...(cells ? { cells } : {}) })
  }
  return out
}

/** A charge burning as kept on the device (lib/terrain/terrainDb.ts StoredCharge, the same shape). */
export interface KeptCharge {
  key: string
  x: string
  y: string
  z: string
  plane: number
  armedWall: number
  from: { x: string; y: string; z: string }
  /** Quarry Charge+; absent for a Quarry Charge. */
  kind?: 'plus'
}

/**
 * How long a charge read back from storage (a reload mid-fuse, another tab) waits past its fuse's end before its blast
 * is tried, in milliseconds: the tab that armed it, if it is still open, goes first. Either way it blasts once.
 */
export const RESTORE_GRACE_MS = 1000

/**
 * How long past its fuse's end a charge read back from storage may still blast, in milliseconds (owner's call,
 * 2026-12-03): one older goes out with a word instead, so a field loaded hours or days later never blasts by surprise.
 */
export const KEPT_STALE_MS = 2 * 60_000

/** Whether a charge kept since `armedWall` (Date.now()) is too old to blast at `now` (KEPT_STALE_MS past its fuse's end). */
export const keptStale = (armedWall: number, now: number): boolean => now - armedWall > FUSE_MS + KEPT_STALE_MS

/**
 * A charge's offset from a field's origin as a number, or null when it is too far to be one exactly (past
 * Number.MAX_SAFE_INTEGER less a chunk's room, worked out in bigint): such a charge never blasts, since an inexact offset
 * could land it in another chunk.
 */
export function exactOffset(at: bigint, origin: bigint): number | null {
  const d = at - origin
  return d > SAFE_SPAN || d < -SAFE_SPAN ? null : Number(d)
}
const SAFE_SPAN = BigInt(Number.MAX_SAFE_INTEGER) - 64n

/** Charges read back from storage: well formed only; anything else is left out. A fuse over is kept (keptStale says whether it may still blast). */
export function tidyKeptCharges(v: unknown, now: number): KeptCharge[] {
  if (!Array.isArray(v)) return []
  const out: KeptCharge[] = []
  const int = (n: unknown): n is string => typeof n === 'string' && INT.test(n)
  for (const c of v as Array<Partial<KeptCharge> | null>) {
    if (!c || typeof c !== 'object') continue
    const { key, x, y, z, plane, armedWall, from, kind } = c
    if (typeof key !== 'string' || !key || key.length > 80 || !int(x) || !int(y) || !int(z) || (plane !== 0 && plane !== 1)) continue
    if (typeof armedWall !== 'number' || !Number.isFinite(armedWall) || armedWall > now + DROP_LIFE_MS) continue
    if (!from || typeof from !== 'object' || !int(from.x) || !int(from.y) || !int(from.z)) continue
    // A row an earlier version kept says which side its box of 14 reached further: the box is centred now.
    const plus = kind === 'plus' ? { kind } : {}
    out.push({ key, x, y, z, plane, armedWall, from: { x: from.x, y: from.y, z: from.z }, ...plus })
  }
  return out
}

/**
 * The cells a body passes through on one step, from `from` to `to` (whole
 * cells, any frame), both ends counted: so a quick step still collects what
 * it went through. A jump of more than `max` cells (a hop, a respawn) counts
 * only where it lands.
 */
export function stepCells(from: readonly [number, number, number] | null, to: readonly [number, number, number], max = 8): Cell[] {
  const end: Cell = [to[0], to[1], to[2]]
  if (!from) return [end]
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
  const n = Math.max(Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2]))
  if (n === 0 || n > max) return [end]
  const out: Cell[] = []
  for (let i = 0; i <= n; i++) {
    const c: Cell = [Math.round(from[0] + (d[0] * i) / n), Math.round(from[1] + (d[1] * i) / n), Math.round(from[2] + (d[2] * i) / n)]
    if (!out.some((o) => o[0] === c[0] && o[1] === c[1] && o[2] === c[2])) out.push(c)
  }
  return out
}

/** The cells a body standing in `feet` takes: its own and the one above (the head). */
export function bodyAt(feet: readonly [number, number, number]): Cell[] {
  return [[feet[0], feet[1], feet[2]], [feet[0], feet[1] + 1, feet[2]]]
}

/* ---- Drops flying to you (owner, 2026-11-28) ---- */

/** The distance from a drop's middle to the body's, in gibsons. No allocation: the frame asks it of every drop. */
export function homeDistance(dx: number, dy: number, dz: number): number {
  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

/** Whether a drop this far away flies to you: within HOME_RADIUS, the edge counted. */
export const homesFrom = (distance: number): boolean => distance <= HOME_RADIUS

/** How far a drop has flown `ms` after it set off, in gibsons: speeding up at HOME_ACCEL to HOME_MAX_SPEED, then steady. */
export function flown(ms: number): number {
  const t = Math.max(0, ms) / 1000
  const tv = HOME_MAX_SPEED / HOME_ACCEL
  return t < tv ? 0.5 * HOME_ACCEL * t * t : 0.5 * HOME_ACCEL * tv * tv + HOME_MAX_SPEED * (t - tv)
}

/** How long a drop takes to fly `distance` gibsons, in milliseconds (flown's inverse); with reduced motion, HOME_REDUCED_MS. */
export function flightMs(distance: number, reduced = false): number {
  if (reduced) return HOME_REDUCED_MS
  const d = Math.max(0, distance)
  const tv = HOME_MAX_SPEED / HOME_ACCEL
  const dv = 0.5 * HOME_ACCEL * tv * tv
  return 1000 * (d <= dv ? Math.sqrt((2 * d) / HOME_ACCEL) : tv + (d - dv) / HOME_MAX_SPEED)
}

/** How much of its flight a drop has made `ms` after it set off, 0 to 1 (the shader works the same from the same numbers). */
export function flightShare(ms: number, distance: number, reduced = false): number {
  if (ms <= 0) return 0
  if (reduced || distance <= 1e-6) return Math.min(1, ms / flightMs(distance, reduced))
  return Math.min(1, flown(ms) / distance)
}

/** A drop's middle in a field (cs offsets from `origin`, continuous), worked out once per drop and field. */
export interface DropPlace { origin: unknown; x: number; y: number; z: number }
const placeCache = new WeakMap<Drop, DropPlace>()
/**
 * Where a drop floats in the field whose origin is `origin`: its cell's middle.
 * The bigints are made only the first time a drop is asked of a field; after
 * that it is a lookup, so a frame (or a stream of pickups) asking again makes
 * nothing.
 */
export function dropPlace(d: Drop, origin: { x: bigint; y: bigint; z: bigint }): DropPlace {
  let p = placeCache.get(d)
  if (!p) { p = { origin: null, x: 0, y: 0, z: 0 }; placeCache.set(d, p) }
  if (p.origin !== origin) {
    p.origin = origin
    p.x = Number(BigInt(d.x) - origin.x) + 0.5
    p.y = Number(BigInt(d.y) - origin.y) + 0.5
    p.z = Number(BigInt(d.z) - origin.z) + 0.5
  }
  return p
}

/** A number from 0 to 1 that is a drop's own, from its cell (a cheap hash: neighbours differ). */
export function dropChance(x: number, y: number, z: number): number {
  const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453
  return v - Math.floor(v)
}

/**
 * How long a drop this far away waits before it sets off, in milliseconds:
 * the nearer sooner, with its own chance, at most HOME_STAGGER_MS. None with
 * reduced motion.
 */
export function homeDelay(distance: number, chance: number, reduced = false): number {
  if (reduced) return 0
  const near = Math.max(0, Math.min(1, distance / HOME_RADIUS))
  return HOME_STAGGER_MS * (0.55 * near + 0.45 * Math.max(0, Math.min(1, chance)))
}
