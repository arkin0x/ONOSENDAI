/**
 * collide.ts - a walker against the builds on a well's curved surface (WELL-BUILDING-SHEET.md rule 7): it stands on a
 * cell's outer sphere and stops at its side planes, worked out by the same exact ray walk as the aim (wellGrid.ts
 * rayWalk), in the well frame. Up is away from the core's centre, as the pull makes it.
 *
 * | Case | What happens |
 * |---|---|
 * | coming down onto a cell | stood on its top: the point on the cell's outer sphere, the speed into it gone |
 * | walking into a cell's side | held at the side plane, the speed into it gone, the rest of the move slides along it |
 * | a single cell in the way, on the ground | stepped up onto it when the two cells over it are open (the body is a gibson tall) |
 * | the head under a cell | held under it, the speed up gone |
 * | starting inside a cell (it was built round you) | lifted onto the top of the cells over you |
 *
 * The core is not a build: the wells' own step (lib/gravityWell/wellWalk.ts) holds the walker on it.
 */

import { cellOf, inLayers, rayWalk, type RayHit, type Solid, type WellGrid } from './wellGrid'

/** The walker's body, gibsons over its feet (store/walkBody.ts BODY_MIN). */
export const BODY = 1
/** How far short of a face the walker is held, gibsons. */
const EPS = 1e-4
/** How far from a side face the walker is held, gibsons, square to it. */
const CLEAR = 0.05
/** The head's height over the feet for the sweep, gibsons: a hair under the body, so a ceiling exactly a body up is no wall. */
const HEAD = BODY - 0.02
/** At most this many slides in one move. */
const SLIDES = 3

type V = Float64Array | number[]

const len3 = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z)

/** Out of a cell built round the point: up onto the top of the solid run over it. Whether it moved. */
function liftOut(g: WellGrid, solid: Solid, p: V): boolean {
  const c = cellOf(g, p[0], p[1], p[2])
  if (!inLayers(g, c) || !solid(c.f, c.i, c.j, c.k)) return false
  let k = c.k
  while (k + 1 < g.layers && solid(c.f, c.i, c.j, k + 1)) k++
  const rho = len3(p[0], p[1], p[2])
  const to = g.r + (k + 1) * g.h + EPS
  p[0] *= to / rho; p[1] *= to / rho; p[2] *= to / rho
  return true
}

/** The point moved out from the centre by `by` gibsons. */
function raise(p: V, by: number): void {
  const rho = len3(p[0], p[1], p[2])
  if (rho < 1e-9) return
  const k = (rho + by) / rho
  p[0] *= k; p[1] *= k; p[2] *= k
}

/** The point moved out from the centre to `r` when it is nearer than that. */
function atLeast(p: V, r: number): void {
  const rho = len3(p[0], p[1], p[2])
  if (rho >= r || rho < 1e-9) return
  p[0] *= r / rho; p[1] *= r / rho; p[2] *= r / rho
}

/** Whether the cells over the cell (f, i, j, k) are open for a body standing on it. */
export function roomOver(g: WellGrid, solid: Solid, f: number, i: number, j: number, k: number): boolean {
  const over = Math.ceil(BODY / g.h)
  for (let q = 1; q <= over; q++) if (k + q < g.layers && solid(f, i, j, k + q)) return false
  return true
}

/**
 * The walker's feet moved from `p0` to `p` (well frame, gibsons): `p` and `v` are changed so it goes through no build.
 * True when it ends standing on a build's top; `n` is then its up there (a unit vector out of the centre).
 */
export function sweepBuilds(g: WellGrid, solid: Solid, p0: V, p: V, v: V, grounded: boolean, n: V): boolean {
  const a = [p0[0], p0[1], p0[2]]
  if (liftOut(g, solid, a)) {
    const rho = len3(a[0], a[1], a[2])
    // The move keeps its length; its start is now on top.
    const k = rho / len3(p0[0], p0[1], p0[2])
    p[0] *= k; p[1] *= k; p[2] *= k
  }
  // A straight step between two points on a sphere dips under it by L^2 / 8R: the sweep runs that much higher, so a step
  // along the core's surface never passes under it, and is put back down after.
  // The core is solid and holds the walker on its own (the wells' step, after this): a move ending inside it is swept to
  // its surface, so a step along the ground still meets what stands on it.
  atLeast(a, g.r)
  atLeast(p, g.r)
  const step = len3(p[0] - a[0], p[1] - a[1], p[2] - a[2])
  const lift = (step * step) / (8 * g.r) + 1e-7
  raise(a, lift)
  raise(p, lift)
  // Where this move starts, at the sweep's height: where it goes back to if it would end in a cell.
  const s0 = [a[0], a[1], a[2]]
  // A body already in a cell where it starts (a cell over its head, as it was lifted out of one) is let move: held, it would stay there.
  const startIn = bodyIn(g, solid, s0)
  let standing = false
  // One step up a move, at most: a step is one layer, as a world block's is, and never a stair climbed at once.
  let stepped = false
  // Whether the last slide still met a face: with no slides left, the move ends where it was held.
  let met = false
  const dir = [0, 0, 0]
  for (let s = 0; s < SLIDES; s++) {
    const dx = p[0] - a[0], dy = p[1] - a[1], dz = p[2] - a[2]
    const L = len3(dx, dy, dz)
    met = false
    if (L < 1e-9) break
    dir[0] = dx / L; dir[1] = dy / L; dir[2] = dz / L
    // The feet, and the same move a body's height up: a wall the feet pass under (a ledge, a ceiling) stops the head.
    const feet = sweepRay(g, solid, a, dir, L)
    const head = headRay(g, solid, a, p)
    const headFirst = head !== null && (feet === null || head.share < feet.t / L)
    const hit = headFirst ? head.hit : feet
    if (!hit) break
    met = true
    const c = hit.cell
    if (!headFirst && hit.through === 'side' && (grounded || standing) && !stepped) {
      // A single cell in the way: stepped up onto it, when it is low enough and the body has room over it.
      const top = g.r + (c.k + 1) * g.h
      const rho = len3(a[0], a[1], a[2])
      const rise = top - rho
      if (rise > -lift - EPS && rise <= g.h * 1.02 + EPS && roomOver(g, solid, c.f, c.i, c.j, c.k)) {
        // As high over the top as the sweep runs over the ground, so the step's chord never dips back into it.
        const up = top + lift + EPS - rho
        const ka = (rho + up) / rho
        a[0] *= ka; a[1] *= ka; a[2] *= ka
        const pr = len3(p[0], p[1], p[2])
        const kp = (pr + up) / pr
        p[0] *= kp; p[1] *= kp; p[2] *= kp
        standing = true
        stepped = true
        continue
      }
    }
    // Held short of the face: a side by CLEAR square to it, so the next move never starts on its plane, where a float
    // could put it on either side (and in the cell); a top or bottom by EPS.
    const nn = hit.normal
    const at = headFirst ? head.share * L : hit.t
    const into = -(dir[0] * nn[0] + dir[1] * nn[1] + dir[2] * nn[2])
    const t = hit.through === 'side' ? Math.max(0, at - CLEAR / Math.max(into, 1e-6)) : Math.max(0, at - EPS)
    const hx = a[0] + dir[0] * t, hy = a[1] + dir[1] * t, hz = a[2] + dir[2] * t
    // The speed into the face gone, and the rest of the move along it.
    const vin = v[0] * nn[0] + v[1] * nn[1] + v[2] * nn[2]
    if (vin < 0) { v[0] -= vin * nn[0]; v[1] -= vin * nn[1]; v[2] -= vin * nn[2] }
    const left = 1 - t / L
    let rx = dx * left, ry = dy * left, rz = dz * left
    const rin = rx * nn[0] + ry * nn[1] + rz * nn[2]
    if (rin < 0) { rx -= rin * nn[0]; ry -= rin * nn[1]; rz -= rin * nn[2] }
    a[0] = hx; a[1] = hy; a[2] = hz
    if (!headFirst && hit.through === 'top') {
      // On the cell's top, the rest of the move run as high over it as the sweep runs over the ground: a slide started
      // exactly on the top sphere starts inside the cell to the ray walk, which then meets nothing at all, and the next
      // step's riser was walked into with no step up (owner's sandbox, 2027-01-01: stuck at the second stair, then the
      // camera in the riser). Put back onto the top sphere once the move is done (below).
      const top = g.r + (c.k + 1) * g.h
      const rho = len3(hx, hy, hz)
      const over = top + lift + EPS
      a[0] = hx * over / rho; a[1] = hy * over / rho; a[2] = hz * over / rho
      standing = true
      n[0] = hx / rho; n[1] = hy / rho; n[2] = hz / rho
    }
    p[0] = a[0] + rx; p[1] = a[1] + ry; p[2] = a[2] + rz
  }
  // Out of slides while still meeting faces (into a corner): the move ends where it was last held.
  if (met) { p[0] = a[0]; p[1] = a[1]; p[2] = a[2] }
  // Standing after a slide along the top: still on that same sphere where the move ended.
  if (standing) {
    const c = cellOf(g, p[0], p[1], p[2])
    const rho = len3(p[0], p[1], p[2])
    const under = Math.floor((rho - g.r) / g.h + 1e-6) - 1
    if (under >= 0 && under < g.layers && solid(c.f, c.i, c.j, under)) {
      const top = g.r + (under + 1) * g.h
      if (Math.abs(rho - top) < 0.05) { p[0] *= top / rho; p[1] *= top / rho; p[2] *= top / rho }
      n[0] = p[0] / top; n[1] = p[1] / top; n[2] = p[2] / top
      const vr = v[0] * n[0] + v[1] * n[1] + v[2] * n[2]
      if (vr < 0) { v[0] -= vr * n[0]; v[1] -= vr * n[1]; v[2] -= vr * n[2] }
    } else standing = false
  }
  if (!standing) raise(p, -lift)
  // The head: the body's top moved the same way, never into a cell's bottom.
  const rho1 = len3(p[0], p[1], p[2])
  if (rho1 > 1e-9) {
    const ux = p[0] / rho1, uy = p[1] / rho1, uz = p[2] / rho1
    const hc = cellOf(g, p[0] + ux * BODY, p[1] + uy * BODY, p[2] + uz * BODY)
    const feet = cellOf(g, p[0], p[1], p[2])
    if (inLayers(g, hc) && solid(hc.f, hc.i, hc.j, hc.k) && hc.k > feet.k) {
      const to = g.r + hc.k * g.h - BODY - EPS
      if (to > g.r && !inSolid(g, solid, ux * to, uy * to, uz * to)) { p[0] = ux * to; p[1] = uy * to; p[2] = uz * to }
      const vr = v[0] * ux + v[1] * uy + v[2] * uz
      if (vr > 0) { v[0] -= vr * ux; v[1] -= vr * uy; v[2] -= vr * uz }
    }
  }
  // Never ending in a cell (the body's feet or its head): back where the move started, its speed across gone. A move
  // the slides could not finish cleanly is lost, never let through a wall.
  if (!startIn && bodyIn(g, solid, p)) {
    p[0] = s0[0]; p[1] = s0[1]; p[2] = s0[2]
    if (!bodyIn(g, solid, p)) {
      const r = len3(p[0], p[1], p[2])
      const ux = p[0] / r, uy = p[1] / r, uz = p[2] / r
      const vr = v[0] * ux + v[1] * uy + v[2] * uz
      v[0] = vr * ux; v[1] = vr * uy; v[2] = vr * uz
      if (!standing) raise(p, -lift)
      else {
        // It started on a top: still on it.
        const under = Math.floor((r - g.r) / g.h + 1e-6) - 1
        const top = g.r + (under + 1) * g.h
        if (under >= 0 && Math.abs(r - top) < lift + 2 * EPS) { p[0] = ux * top; p[1] = uy * top; p[2] = uz * top; n[0] = ux; n[1] = uy; n[2] = uz }
        else { standing = false; raise(p, -lift) }
      }
    }
  }
  return standing
}

/** Whether the point is in a built cell. */
function inSolid(g: WellGrid, solid: Solid, x: number, y: number, z: number): boolean {
  const c = cellOf(g, x, y, z)
  return inLayers(g, c) && solid(c.f, c.i, c.j, c.k)
}

/** Whether a body standing at `p` (its feet a hair over it, its head under BODY) is in a built cell. */
export function bodyIn(g: WellGrid, solid: Solid, p: V): boolean {
  const r = len3(p[0], p[1], p[2])
  if (r < 1e-9) return false
  const ux = p[0] / r, uy = p[1] / r, uz = p[2] / r
  for (const up of [1e-4, HEAD / 2, HEAD]) if (inSolid(g, solid, ux * (r + up), uy * (r + up), uz * (r + up))) return true
  return false
}

/** The feet's ray: the first cell met, none when it starts in one (that is liftOut's). */
function sweepRay(g: WellGrid, solid: Solid, a: V, dir: V, L: number): RayHit | null {
  const hit = rayWalk(g, a as unknown as readonly [number, number, number], dir as unknown as readonly [number, number, number], L, solid, false)
  return hit && hit.through !== 'start' ? hit : null
}

const HA = [0, 0, 0]
const HP = [0, 0, 0]
const HD = [0, 0, 0]
/** The same move, HEAD over the feet: the first cell its head meets, and how far along the move (0..1) that is. */
function headRay(g: WellGrid, solid: Solid, a: V, p: V): { hit: RayHit; share: number } | null {
  const ra = len3(a[0], a[1], a[2]), rp = len3(p[0], p[1], p[2])
  if (ra < 1e-9 || rp < 1e-9) return null
  for (let j = 0; j < 3; j++) { HA[j] = (a[j] * (ra + HEAD)) / ra; HP[j] = (p[j] * (rp + HEAD)) / rp; HD[j] = HP[j] - HA[j] }
  const L = len3(HD[0], HD[1], HD[2])
  if (L < 1e-9) return null
  HD[0] /= L; HD[1] /= L; HD[2] /= L
  const hit = rayWalk(g, HA as unknown as readonly [number, number, number], HD as unknown as readonly [number, number, number], L, solid, false)
  return hit && hit.through !== 'start' ? { hit, share: hit.t / L } : null
}

/**
 * A walker standing on a build, walking on: put back on the top of the cell under its feet when that top is within
 * `gap` below them. True when it was; `n` is its up.
 */
export function snapToBuild(g: WellGrid, solid: Solid, p: V, gap: number, n: V): boolean {
  const rho = len3(p[0], p[1], p[2])
  if (rho < 1e-9) return false
  const c = cellOf(g, p[0], p[1], p[2])
  const under = Math.floor((rho - g.r) / g.h + 1e-6) - 1
  if (under < 0 || under >= g.layers || !solid(c.f, c.i, c.j, under)) return false
  const top = g.r + (under + 1) * g.h
  const drop = rho - top
  if (drop < -1e-3 || drop > gap) return false
  n[0] = p[0] / rho; n[1] = p[1] / rho; n[2] = p[2] / rho
  p[0] = n[0] * top; p[1] = n[1] * top; p[2] = n[2] * top
  return true
}
