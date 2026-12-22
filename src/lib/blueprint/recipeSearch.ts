/**
 * recipeSearch.ts - finds a recipe built wrong: whether the blocks round a struck one are a recipe turned, mirrored, a
 * few blocks out, or touching something. Blocks are compared and nothing else: no key is made. nearMiss.ts asks it for
 * the game's recipes and has the words.
 *
 * How many faults still read as the recipe (`faultsMax`): a third of a small recipe (one in the Compiler's five, two in
 * the Quarry Charge's seven, the owner's builds the rule was tuned on), and from 27 blocks on only as the square root
 * grows: 10 in 46, 16 in 100, 27 in 300. A third of a big build is another build; a slip or two in every wall of it is
 * not. And of the blocks that tell a recipe apart (all but its commonest kind) no more than half may be that commonest
 * kind instead, so a plain box of one block is never a recipe with a wrong heart.
 *
 * A build that touches something gives less to go on, so it may have two faults fewer: none at all under ten blocks (a T
 * on the floor counts only whole), 8 in 46. The placed blocks stuck to it may be three (always fewer than the recipe's
 * own), or a quarter of the recipe's when that is more; past that it is a player's own build that holds its shape.
 *
 * A gap that leaves a build in pieces makes separate builds of a small recipe (coordinator's ruling on #982). From ten
 * blocks up the pieces are still read as the one build, since losing a pod's arm is one block missing.
 *
 * Several recipes built touching each other, the same or different (findSeveral), are a mistake of their own: no one of
 * them is a build with a few blocks stuck to it, so the search above has nothing to say of them.
 *
 * A recipe all of one kind of block (`alone`) has nothing to be told by but how many there are: with more of that block
 * against it, it is a wall, not a build.
 *
 * What it costs: the placed blocks round the hit are walked once (never the natural ground, and never past the most a
 * recipe could hold), and their kinds counted. A recipe whose kinds are not nearly all there, or that leaves too many
 * of the build's own blocks over, is passed over without
 * looking at a single position, which settles almost every build. Only then are its orientations tried, each only where
 * its layers along x, y and z hold as many blocks as the build's do there, less the faults, and from its rarest blocks:
 * with t faults allowed, one of any t + 1 of its blocks must be right, so placing those alone finds every fit, and a
 * fit is dropped at its first fault too many.
 */

import { arrangementFrom, type Cell } from './arrangement'
import { MAX_SIDE, cellAt, type Arrangement } from './format'
import { ANY_BLOCK, fitsGuide } from '../flare/flareRecipe'
import { sameArrangement } from './recipes'

type Read = (x: number, y: number, z: number) => number
type Natural = (x: number, y: number, z: number) => boolean

/** One orientation of a recipe: its blocks as offsets from its box's low corner, its size, and whether it is turned. */
export interface Pose {
  size: readonly [number, number, number]
  blocks: ReadonlyArray<readonly [number, number, number, number]>
  turned: boolean
}

/** A recipe's blocks where they were found, and what is wrong. */
export interface Fit {
  /** Which recipe, by its place in the list searched. */
  recipe: number
  turned: boolean
  touching: 'ground' | 'block' | null
  wrong: Array<{ is: number; should: number }>
  missing: number
  /** The build: the recipe's blocks that are there, and the placed blocks stuck to them. */
  build: Array<{ at: [number, number, number]; id: number; natural: boolean }>
}

/** The most blocks wrong and missing together in an air gapped build of a recipe of `n` blocks. */
export function faultsMax(n: number): number {
  return Math.min(Math.floor((n - 1) / 3), Math.floor(1.6 * Math.sqrt(n)))
}
/** The same for a build that touches something. */
export function faultsMaxTouching(n: number): number {
  return Math.max(0, faultsMax(n) - 2)
}
/** The most placed blocks stuck to a recipe of `n` blocks (coordinator's ruling on #973 for the small ones: 3), always fewer than its own. */
export function extraMax(n: number): number {
  return Math.max(Math.min(3, n - 1), Math.floor(n / 4))
}

const PERMS: ReadonlyArray<readonly [number, number, number]> = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]

/** Every distinct orientation of a recipe (the 48 turns and mirrors of its box), the right way round first. */
export function posesOf(recipe: Arrangement): Pose[] {
  const seen: Arrangement[] = []
  const out: Pose[] = []
  const src = blocksOf(recipe)
  for (const p of PERMS) for (let flips = 0; flips < 8; flips++) {
    const s = [flips & 1 ? -1 : 1, flips & 2 ? -1 : 1, flips & 4 ? -1 : 1]
    const a = arrangementFrom(src.map((b) => ({ at: [s[0] * b[p[0]], s[1] * b[p[1]], s[2] * b[p[2]]] as Cell, id: b[3] })))!
    if (seen.some((b) => sameArrangement(a, b))) continue
    seen.push(a)
    out.push({ size: a.size, blocks: blocksOf(a), turned: out.length > 0 })
  }
  return out
}

function blocksOf(a: Arrangement): Array<readonly [number, number, number, number]> {
  const out: Array<readonly [number, number, number, number]> = []
  a.cells.forEach((id, i) => { if (id) { const [x, y, z] = cellAt(a.size, i); out.push([x, y, z, id]) } })
  return out
}

/** One orientation, ready to compare: its blocks rarest kind first (the "any block" cell last), four numbers each, and how many are in each layer along x, y and z. */
interface Laid { turned: boolean; at: Int32Array; layers: readonly [Int32Array, Int32Array, Int32Array] }

/** A recipe, ready to search for. */
interface Plan {
  n: number
  faults: number
  faultsTouching: number
  extra: number
  /** Its kinds, rarest first: how many of each, and where they start in every orientation's blocks. */
  kinds: Array<{ id: number; count: number; from: number }>
  /** Its commonest kind, and how many blocks are of any other (the "any block" cell counted in neither). */
  common: number
  telling: number
  any: number
  /** All of one kind of block, so only their number tells it from a wall of them. */
  alone: boolean
  /** Its orientation `i`, the right way round first; null past the last. Laid out when first asked for. */
  laid: (i: number) => Laid | null
}

function planOf(recipe: Arrangement): Plan {
  const src = blocksOf(recipe)
  const count = new Map<number, number>()
  for (const b of src) if (b[3] !== ANY_BLOCK) count.set(b[3], (count.get(b[3]) ?? 0) + 1)
  const kinds = [...count].map(([id, c]) => ({ id, count: c, from: 0 })).sort((a, b) => a.count - b.count || a.id - b.id)
  let from = 0
  for (const k of kinds) { k.from = from; from += k.count }
  const place = new Map(kinds.map((k, i) => [k.id, i]))
  const rank = (id: number): number => place.get(id) ?? kinds.length
  const common = kinds[kinds.length - 1]
  const n = src.length
  const sorted = [...src].sort((a, b) => rank(a[3]) - rank(b[3]))
  const laid: Laid[] = []
  const marks = new Set<string>()
  let turn = 0
  // The next of the 48 turns and mirrors that is not one already laid, told by a sum over its blocks in any order.
  const next = (): boolean => {
    while (turn < 48) {
      const p = PERMS[turn >> 3], flips = turn & 7
      turn++
      const size = [recipe.size[p[0]], recipe.size[p[1]], recipe.size[p[2]]]
      const at = new Int32Array(4 * n)
      let one = 0, two = 0
      sorted.forEach((b, j) => {
        let h = b[3]
        for (let a = 0; a < 3; a++) {
          const v = flips & (1 << a) ? size[a] - 1 - b[p[a]] : b[p[a]]
          at[4 * j + a] = v
          h = h * 16 + v
        }
        at[4 * j + 3] = b[3]
        one = (one + Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)) | 0
        h = Math.imul(h ^ (h >>> 13), 0x297a2d39)
        two = (two + (h ^ (h >>> 16))) | 0
      })
      const mark = `${size}:${one}:${two}`
      if (marks.has(mark)) continue
      marks.add(mark)
      laid.push({ turned: laid.length > 0, at, layers: layersOf(at) })
      return true
    }
    return false
  }
  return {
    n, faults: faultsMax(n), faultsTouching: faultsMaxTouching(n), extra: extraMax(n), kinds,
    common: common?.id ?? 0, telling: from - (common?.count ?? 0), any: n - from,
    alone: kinds.length === 1 && n === from,
    laid: (i) => (i < laid.length || next() ? laid[i] : null),
  }
}

function layersOf(at: Int32Array): Laid['layers'] {
  const out = [new Int32Array(MAX_SIDE), new Int32Array(MAX_SIDE), new Int32Array(MAX_SIDE)] as const
  for (let j = 0; j < at.length; j += 4) for (let a = 0; a < 3; a++) out[a][at[j + a]]++
  return out
}

/** The most recipes counted in one piece; more is a player's own wall. */
export const SEVERAL_MAX = 8

/** Recipes ready to search for: made once for a list. */
export interface RecipeSet {
  plans: Plan[]
  /** The most placed blocks a build of any of them can hold. */
  most: number
}

export function recipeSet(recipes: ReadonlyArray<Arrangement>): RecipeSet {
  const plans = recipes.map(planOf)
  return { plans, most: Math.max(0, ...plans.map((p) => p.n + p.extra)) }
}

// Every block looked at round one hit, kept in a cube about it so none is asked for twice. One cube for the page, its
// cells marked with the search that filled them, so nothing is cleared or made for each aim.
const HALF = MAX_SIDE + 4
const WIDE = 2 * HALF + 1
let ids: Uint16Array | null = null
let marks: Int32Array | null = null
let walked: Int32Array | null = null
let search = 0

function countKinds(placed: ReadonlyArray<number>): { total: number; kinds: Map<number, number> } {
  const kinds = new Map<number, number>()
  for (let i = 3; i < placed.length; i += 4) kinds.set(placed[i], (kinds.get(placed[i]) ?? 0) + 1)
  return { total: placed.length / 4, kinds }
}

/** A cell as one number, for sets: offsets from the hit, far inside its span. */
const pack = (dx: number, dy: number, dz: number): number => ((dx + 512) * 1024 + (dy + 512)) * 1024 + (dz + 512)

/** Several recipes, or several of one, each whole and the right way round, touching each other, and nothing else in the piece. */
export interface Several {
  /** Which recipes, by their place in the list searched, and how many of each. */
  parts: Array<{ recipe: number; copies: number }>
  ground: boolean
  build: Fit['build']
}

/**
 * Whether the placed blocks in one piece with `hit` are exactly two or more whole recipes, the same or different; null
 * when they are anything else, one whole recipe included (four missiles in a square are the Missile Battery). The fewest
 * that make up the piece win: two batteries, not eight missiles. The same answer from every block of the piece.
 *
 * Every block is in just one of them, so the lowest one left (by x, then y, then z) is always the lowest of its build:
 * each recipe has one place to be tried there, and only one that fits whole is gone on with.
 *
 * At most one of them is a recipe all of one kind of block: a wall of it is as many of those as you like, and nobody
 * meant any of them.
 */
export function findSeveral(read: Read, hit: Cell, natural: Natural | undefined, set: RecipeSet): Several | null {
  const nat: Natural = (x, y, z) => !!natural?.(x, y, z)
  if (!read(hit[0], hit[1], hit[2]) || nat(hit[0], hit[1], hit[2])) return null
  const largest = Math.max(0, ...set.plans.map((p) => p.n))
  const key = (x: number, y: number, z: number): number => pack(x - hit[0], y - hit[1], z - hit[2])
  const build: Fit['build'] = [{ at: [hit[0], hit[1], hit[2]], id: read(hit[0], hit[1], hit[2]), natural: false }]
  const seen = new Set([key(hit[0], hit[1], hit[2])])
  let ground = false
  for (let i = 0; i < build.length; i++) {
    const [x, y, z] = build[i].at
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const k = key(x + dx, y + dy, z + dz)
      if (seen.has(k)) continue
      const id = read(x + dx, y + dy, z + dz)
      if (!id) continue
      if (nat(x + dx, y + dy, z + dz)) { ground = true; continue }
      seen.add(k)
      build.push({ at: [x + dx, y + dy, z + dz], id, natural: false })
      if (build.length > largest * SEVERAL_MAX) return null
    }
  }
  // A block no recipe has a place for: a player's own build, told without trying a single one.
  if (!set.plans.some((p) => p.any)) {
    const used = new Set(set.plans.flatMap((p) => p.kinds.map((k) => k.id)))
    if (build.some((b) => !used.has(b.id))) return null
  }
  const lowFirst = [...build].sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.at[2] - b.at[2])
  const place = new Map(lowFirst.map((b, i) => [key(b.at[0], b.at[1], b.at[2]), i]))
  const taken = new Uint8Array(lowFirst.length)
  // The biggest first, so the fewest are found early and little else is tried after.
  const tries = set.plans.map((p, recipe) => ({ recipe, n: p.n, alone: p.alone, at: p.laid(0)!.at })).sort((a, b) => b.n - a.n)
  const lows = tries.map(({ at }) => {
    let low = 0
    for (let j = 4; j < at.length; j += 4) if ((at[j] - at[low] || at[j + 1] - at[low + 1] || at[j + 2] - at[low + 2]) < 0) low = j
    return low
  })
  /** The blocks recipe `t` takes with its lowest at `first`, or null when one is not there, not its kind or taken. */
  const fits = (t: number, first: number): number[] | null => {
    const { at } = tries[t], low = lows[t], [x, y, z] = lowFirst[first].at
    const out: number[] = []
    for (let j = 0; j < at.length; j += 4) {
      const i = place.get(key(x + at[j] - at[low], y + at[j + 1] - at[low + 1], z + at[j + 2] - at[low + 2]))
      if (i === undefined || taken[i] || !fitsGuide(at[j + 3], lowFirst[i].id)) return null
      out.push(i)
    }
    return out
  }
  let best: number[] | null = null
  const chosen: number[] = []
  const go = (from: number, left: number, alone = false): void => {
    if (!left) { best = [...chosen]; return }
    // Only fewer than the best so far is worth going on for.
    if (chosen.length + Math.ceil(left / largest) > (best ? best.length - 1 : SEVERAL_MAX)) return
    while (taken[from]) from++
    for (let t = 0; t < tries.length; t++) {
      if (tries[t].n > left || (alone && tries[t].alone)) continue
      const own = fits(t, from)
      if (!own) continue
      for (const i of own) taken[i] = 1
      chosen.push(tries[t].recipe)
      go(from, left - own.length, alone || tries[t].alone)
      chosen.pop()
      for (const i of own) taken[i] = 0
    }
  }
  go(0, lowFirst.length)
  const found = best as number[] | null
  if (!found || found.length < 2) return null
  const parts = [...new Set(found)].sort((a, b) => a - b).map((recipe) => ({ recipe, copies: found.filter((r) => r === recipe).length }))
  return { parts, ground, build }
}

/**
 * The recipe built wrong at `hit`: the one with the fewest faults. 'right' when a recipe stands there built right and
 * air gapped, null when none is near. The same answer from every block of the build. `natural` tells natural ground, which
 * can be one of a recipe's blocks, but a build must hold a block someone placed, and striking natural ground finds only
 * a recipe that block is part of.
 */
export function findRecipe(read: Read, hit: Cell, natural: Natural | undefined, set: RecipeSet): Fit | 'right' | null {
  ids ??= new Uint16Array(WIDE ** 3)
  marks ??= new Int32Array(WIDE ** 3)
  walked ??= new Int32Array(WIDE ** 3)
  const seen = ids, mark = marks, walk = walked, now = ++search
  const [hx, hy, hz] = hit
  // Everything below is in offsets from the hit.
  const cell = (x: number, y: number, z: number): number => {
    if (x < -HALF || x > HALF || y < -HALF || y > HALF || z < -HALF || z > HALF) return read(hx + x, hy + y, hz + z)
    const k = ((x + HALF) * WIDE + (y + HALF)) * WIDE + (z + HALF)
    if (mark[k] !== now) { mark[k] = now; seen[k] = read(hx + x, hy + y, hz + z) }
    return seen[k]
  }
  const isNatural = (x: number, y: number, z: number): boolean => !!natural?.(hx + x, hy + y, hz + z)
  if (!cell(0, 0, 0)) return null
  const hitNatural = isNatural(0, 0, 0)

  // Where the walk starts: the hit, or, struck on natural ground, the placed blocks close by.
  const starts: Array<[number, number, number]> = []
  if (!hitNatural) starts.push([0, 0, 0])
  else for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) if (cell(x, y, z) && !isNatural(x, y, z)) starts.push([x, y, z])
  if (!starts.length) return null

  /** The placed blocks reachable in steps of `step` cells, and the kinds of natural ground beside them; null past the most a recipe holds. */
  const around = (step: number): { placed: number[]; ground: Set<number> } | null => {
    const id = ++search
    // `cell` keeps its own mark (`now`), so walking again reads nothing twice.
    const placed: number[] = []
    const ground = new Set<number>()
    const visit = (x: number, y: number, z: number): void => {
      if (x < -HALF || x > HALF || y < -HALF || y > HALF || z < -HALF || z > HALF) return
      const k = ((x + HALF) * WIDE + (y + HALF)) * WIDE + (z + HALF)
      if (walk[k] === id) return
      walk[k] = id
      const v = cell(x, y, z)
      if (!v) return
      if (isNatural(x, y, z)) ground.add(v)
      else placed.push(x, y, z, v)
    }
    for (const s of starts) visit(s[0], s[1], s[2])
    for (let i = 0; i < placed.length; i += 4) {
      if (placed.length > 4 * set.most) return null
      const x = placed[i], y = placed[i + 1], z = placed[i + 2]
      for (let dx = -step; dx <= step; dx++) for (let dy = -step; dy <= step; dy++) for (let dz = -step; dz <= step; dz++) visit(x + dx, y + dy, z + dz)
    }
    return { placed, ground }
  }
  // Two cells at a step, over a gap one block wide, so the pieces a missing block leaves are found together; beside a
  // big build that is too much, and only what touches counts.
  const struck = around(1)
  const near = around(2) ?? struck
  if (!near) return null
  // The placed blocks in one piece with the hit are all the recipe's or stuck to it (struck on natural ground, the
  // placed blocks beside it may be several builds, so nothing is known of them).
  if (!struck && !hitNatural) return null
  const piece = hitNatural ? null : countKinds(struck!.placed)
  const { placed, ground } = near
  const byKind = new Map<number, number[]>()
  for (let i = 0; i < placed.length; i += 4) {
    const l = byKind.get(placed[i + 3])
    if (l) l.push(i); else byKind.set(placed[i + 3], [i])
  }
  const have = (id: number): number => byKind.get(id)?.length ?? 0
  // The placed blocks in each layer along x, y and z, and, along each, where a recipe's low corner may be (`may`).
  const layers = [new Int32Array(WIDE), new Int32Array(WIDE), new Int32Array(WIDE)]
  const lo = [WIDE, WIDE, WIDE], hi = [0, 0, 0]
  for (let i = 0; i < placed.length; i += 4) for (let a = 0; a < 3; a++) {
    const l = placed[i + a] + HALF
    layers[a][l]++
    if (l < lo[a]) lo[a] = l
    if (l > hi[a]) hi[a] = l
  }
  const may = [new Uint8Array(WIDE + MAX_SIDE), new Uint8Array(WIDE + MAX_SIDE), new Uint8Array(WIDE + MAX_SIDE)]
  /** Mark the places where an orientation's layers and the placed blocks' agree well enough; false when there are none. */
  const line = (plan: Plan, laid: Laid): boolean => {
    let loose: Int32Array[] | null = null
    if (plan.kinds.some((k) => ground.has(k.id))) {
      loose = [new Int32Array(MAX_SIDE), new Int32Array(MAX_SIDE), new Int32Array(MAX_SIDE)]
      for (let j = 0; j < laid.at.length; j += 4) if (ground.has(laid.at[j + 3])) for (let a = 0; a < 3; a++) loose[a][laid.at[j + a]]++
    }
    for (let a = 0; a < 3; a++) {
      const want = laid.layers[a], there = layers[a], free = loose?.[a]
      let any = false
      let size = MAX_SIDE
      while (!want[size - 1]) size--
      may[a].fill(0)
      // Only where it could hold a placed block at all.
      for (let o = lo[a] + MAX_SIDE - size + 1; o <= hi[a] + MAX_SIDE; o++) {
        let could = 0
        for (let l = 0; l < size; l++) {
          const k = o - MAX_SIDE + l
          could += Math.min(want[l], (k >= 0 && k < WIDE ? there[k] : 0) + (free ? free[l] : 0))
        }
        may[a][o] = could >= plan.n - plan.faults ? 1 : 0
        if (may[a][o]) any = true
      }
      if (!any) return false
    }
    return true
  }

  let best: Fit | null = null
  let bestCost = Infinity, bestN = 0

  for (let r = 0; r < set.plans.length; r++) {
    const plan = set.plans[r]
    // The kinds alone: the most of its blocks that could be right. Natural ground of a kind could be any number of it.
    let could = plan.any
    for (const k of plan.kinds) {
      const c = ground.has(k.id) ? k.count : Math.min(k.count, have(k.id))
      could += c
    }
    if (plan.n - could > plan.faults) continue
    // And of the piece struck, what is not the recipe's: wrong blocks and stuck ones, no more than it may have.
    if (piece) {
      let odd = piece.total - plan.any
      for (const k of plan.kinds) odd -= Math.min(k.count, piece.kinds.get(k.id) ?? 0)
      if (odd > plan.faults + plan.extra || piece.total > plan.n + plan.extra) continue
    }

    // The blocks to place: faults + 1 of them cannot all be wrong. One that natural ground could be is never counted.
    const from: Array<{ first: number; end: number; at: number[] }> = []
    let sure = 0
    const kinds = plan.kinds.filter((k) => have(k.id) || !ground.has(k.id))
      .sort((a, b) => Number(ground.has(a.id)) - Number(ground.has(b.id)) || have(a.id) - have(b.id) || a.count - b.count || a.id - b.id)
    for (const k of kinds) {
      if (sure > plan.faults) break
      const take = ground.has(k.id) ? k.count : Math.min(k.count, plan.faults + 1 - sure)
      if (!ground.has(k.id)) sure += take
      const at = byKind.get(k.id)
      if (at) from.push({ first: k.from, end: k.from + take, at })
    }

    let own: Fit | null = null
    let ownCost = Infinity, ownExtra = 0, ownAt = 0
    for (let turn = 0, laid = plan.laid(0); laid; laid = plan.laid(++turn)) {
      if (!line(plan, laid)) continue
      const at = laid.at
      const tried = new Set<number>()
      for (const f of from) for (let b = f.first * 4; b < f.end * 4; b += 4) for (const i of f.at) {
        const ox = placed[i] - at[b], oy = placed[i + 1] - at[b + 1], oz = placed[i + 2] - at[b + 2]
        if (!may[0][ox + HALF + MAX_SIDE] || !may[1][oy + HALF + MAX_SIDE] || !may[2][oz + HALF + MAX_SIDE]) continue
        const key = pack(ox, oy, oz)
        if (tried.has(key)) continue
        tried.add(key)
        const limit = Math.min(plan.faults, ownCost, bestCost)
        let missing = 0, wrong = 0, plain = 0
        for (let j = 0; j < at.length; j += 4) {
          const v = cell(ox + at[j], oy + at[j + 1], oz + at[j + 2])
          if (v === at[j + 3]) continue
          if (!v) missing++
          else if (fitsGuide(at[j + 3], v)) continue
          else wrong++
          if (missing + wrong > limit) break
          if (v === plan.common) plain++
        }
        if (missing + wrong > limit || plain * 2 > plan.telling) continue
        const fit = settle(r, plan, laid, ox, oy, oz, missing, wrong)
        if (!fit) continue
        if (!fit.turned && !fit.touching && !fit.missing && !fit.wrong.length) return 'right'
        // The fewest faults, the right way round before a turn that fits as well, then the fewest blocks stuck to it.
        const cost = missing + wrong + (fit.turned ? 0.5 : 0)
        const extra = fit.build.length - (plan.n - missing)
        if (cost < ownCost || (cost === ownCost && (extra < ownExtra || (extra === ownExtra && own?.turned === fit.turned && key < ownAt)))) {
          own = fit; ownCost = cost; ownExtra = extra; ownAt = key
        }
      }
    }
    // Between recipes the stuck blocks are faults too, so a big recipe a block short is not a small one with company.
    if (own && (ownCost + ownExtra < bestCost || (ownCost + ownExtra === bestCost && plan.n > bestN))) {
      best = own; bestCost = ownCost + ownExtra; bestN = plan.n
    }
  }
  return best

  /** A recipe's blocks at an offset, looked at from outside: what touches them, and whether the hit is one of them. */
  function settle(r: number, plan: Plan, laid: Laid, ox: number, oy: number, oz: number, missing: number, wrongs: number): Fit | null {
    const at = laid.at
    const own = new Set<number>()
    const build: Fit['build'] = []
    const wrong: Fit['wrong'] = []
    const q: Array<[number, number, number]> = []
    let someonePlaced = false, hitRight = false
    for (let j = 0; j < at.length; j += 4) {
      const x = ox + at[j], y = oy + at[j + 1], z = oz + at[j + 2]
      const v = cell(x, y, z)
      if (!v) continue
      const nat = isNatural(x, y, z)
      const ok = fitsGuide(at[j + 3], v)
      if (!nat) someonePlaced = true
      if (!ok) wrong.push({ is: v, should: at[j + 3] })
      if (!x && !y && !z && ok) hitRight = true
      own.add(pack(x, y, z))
      q.push([x, y, z])
      build.push({ at: [hx + x, hy + y, hz + z], id: v, natural: nat })
    }
    if (!someonePlaced) return null
    let hitIn = own.has(pack(0, 0, 0))
    let touching = null as Fit['touching']
    let more = false
    const ownCount = q.length
    const near26 = (c: readonly [number, number, number], f: (x: number, y: number, z: number) => void): void => {
      for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (dx || dy || dz) f(c[0] + dx, c[1] + dy, c[2] + dz)
    }
    const stuck = new Set<number>()
    for (let i = 0; i < q.length; i++) {
      near26(q[i], (x, y, z) => {
        const k = pack(x, y, z)
        if (own.has(k) || stuck.has(k)) return
        const v = cell(x, y, z)
        if (!v) return
        if (plan.alone && v === plan.common) more = true
        // Natural ground anywhere round the recipe's own blocks; what only a stuck block touches is not the recipe's.
        if (isNatural(x, y, z)) { if (i < ownCount) touching = 'ground'; return }
        touching ??= 'block'
        stuck.add(k)
        q.push([x, y, z])
        build.push({ at: [hx + x, hy + y, hz + z], id: v, natural: false })
        if (!x && !y && !z) hitIn = true
      })
      if (more || stuck.size > plan.extra) return null
    }
    const faults = missing + wrongs
    if (!hitIn || (touching && faults > plan.faultsTouching)) return null
    // Digging beside a build on the ground never warns: the struck ground must be one of the recipe's own blocks.
    if (hitNatural && touching && !hitRight) return null
    if (missing && !plan.faultsTouching && !joined(own, q[0])) return null
    return { recipe: r, turned: laid.turned, touching, wrong, missing, build }

    function joined(cells: ReadonlySet<number>, first: [number, number, number]): boolean {
      const got = new Set([pack(first[0], first[1], first[2])])
      const w = [first]
      for (let i = 0; i < w.length; i++) near26(w[i], (x, y, z) => { const k = pack(x, y, z); if (cells.has(k) && !got.has(k)) { got.add(k); w.push([x, y, z]) } })
      return got.size === cells.size
    }
  }
}
