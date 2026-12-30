/**
 * tubeRack.ts - the missiles sitting in the Brawler's tubes (owner, 2026-12-28: "the missiles still dont look like they
 * are coming out of the tubes. the pointy missiles in the tubes never change"), as plain numbers. The pointy missiles in
 * the tubes are the swarm pod's ammo: a launch takes the next loaded tube in a fixed order (the middle first, then
 * round; the sides take turns, as useSwarm's barrage does) and its missile leaves it; an emptied tube stays empty a
 * moment, then loads again with a short slide in, while the pod has missiles for it. Every emptied tube reloads on its
 * own clock (round 5, owner: "subsequent missiles still look like they are coming from behind the launcher instead of
 * from inside the tubes"): the barrage's beat (SCATTER, a missile every 50 ms, the sides in turn) comes back to a tube
 * every 700 ms, after it has loaded again (RELOAD_WAIT_MS + RELOAD_MS), so a launch always leaves a tube with a missile
 * in it. Drawn by tubeMissiles.ts, from the seat and from behind.
 *
 * | When | A tube |
 * |---|---|
 * | a launch takes it (claimTube) | empty at once: its missile is the one flying |
 * | the pod has a missile for it, RELOAD_WAIT_MS after it emptied | loading, sliding in over the last SLIDE_MS |
 * | no pod docked, or the pod has fewer missiles than tubes | the tubes past the pod's count stay empty, the last in the firing order first |
 */

/** Tubes in a launcher. */
export const TUBES = 7
/** How long an emptied tube stays empty before its reload may begin, ms. */
export const RELOAD_WAIT_MS = 250
/** One tube's reload, ms. Each tube loads on its own clock. */
export const RELOAD_MS = 280
/** The slide in at the end of a reload, ms. */
export const SLIDE_MS = 180

interface Side {
  /** Where in the order the next launch looks first. */
  next: number
  /** The empty tubes in the order they emptied, and when (ms). */
  empty: Array<{ tube: number; at: number }>
  /** The tubes loading now and when each reload began (ms). */
  loading: Array<{ tube: number; from: number }>
  /** The tube the last launch took. */
  last: number
}

const newSide = (): Side => ({ next: 0, empty: [], loading: [], last: 0 })
/** The right launcher's (side 1), then the left's (side -1). */
export const tubeRack = { right: newSide(), left: newSide() }

const sideOf = (side: 1 | -1): Side => (side > 0 ? tubeRack.right : tubeRack.left)
const isEmpty = (s: Side, tube: number): boolean => s.empty.some((e) => e.tube === tube)
const loadingOf = (s: Side, tube: number): { tube: number; from: number } | undefined => s.loading.find((l) => l.tube === tube)

/** Every tube loaded, the next launch from the middle tube of each side (a pod docked anew, or for tests). */
export function fillRack(): void {
  for (const s of [tubeRack.right, tubeRack.left]) { s.next = 0; s.empty = []; s.loading = []; s.last = 0 }
}

/**
 * A launch from the `side` launcher at `now` (ms): the first tube from the next in the order with its missile home; with
 * none, the one furthest into its reload; with none loading either, the next in the order. Its missile is gone.
 * Returns the tube.
 */
export function claimTube(side: 1 | -1, now: number): number {
  const s = sideOf(side)
  const from = ((Math.floor(Number.isFinite(s.next) ? s.next : 0) % TUBES) + TUBES) % TUBES
  let tube = -1
  for (let k = 0; k < TUBES && tube < 0; k++) { const t = (from + k) % TUBES; if (!isEmpty(s, t) && !loadingOf(s, t)) tube = t }
  if (tube < 0 && s.loading.length) tube = s.loading.reduce((a, b) => (b.from < a.from ? b : a)).tube
  if (tube < 0) tube = from
  s.next = (tube + 1) % TUBES
  s.last = tube
  s.loading = s.loading.filter((l) => l.tube !== tube)
  if (!isEmpty(s, tube)) s.empty.push({ tube, at: now })
  return tube
}

/** The tube the `side` launcher's last launch took. */
export const lastTube = (side: 1 | -1): number => sideOf(side).last

/** The tubes with a missile in them or on its way in, both sides. */
const held = (): number => 2 * TUBES - tubeRack.right.empty.length - tubeRack.left.empty.length

/**
 * The rack at `now` (ms), holding no more missiles than the pod's `missiles`: finished reloads done, and every empty
 * tube past its wait begun, while the pod has a missile for it. Tubes over the pod's count are emptied, the last in the
 * firing order first.
 */
export function stepRack(now: number, missiles: number): void {
  const have = Number.isFinite(missiles) ? Math.max(0, Math.floor(missiles)) : 0
  for (const s of [tubeRack.right, tubeRack.left]) s.loading = s.loading.filter((l) => now < l.from + RELOAD_MS)
  // More in the tubes than the pod holds (it was spent elsewhere, or it is nearly empty): the tubes furthest from
  // their turn go empty, a side at a time, the side with more first.
  let over = held() - have
  for (let guard = 0; over > 0 && guard < 2 * TUBES; guard++) {
    const s = tubeRack.right.empty.length <= tubeRack.left.empty.length ? tubeRack.right : tubeRack.left
    let tube = -1
    for (let k = TUBES - 1; k >= 0 && tube < 0; k--) { const t = (s.next + k) % TUBES; if (!isEmpty(s, t)) tube = t }
    if (tube < 0) break
    s.loading = s.loading.filter((l) => l.tube !== tube)
    s.empty.push({ tube, at: -Infinity })
    over--
  }
  // Each empty tube past its wait begins loading, the sides in turn, the longest empty first, while the pod has missiles.
  for (let more = true; more;) {
    more = false
    for (const s of [tubeRack.right, tubeRack.left]) {
      if (held() >= have || s.empty.length === 0) continue
      const first = s.empty[0]
      if (now < first.at + RELOAD_WAIT_MS) continue
      s.empty.shift()
      s.loading.push({ tube: first.tube, from: now })
      more = true
    }
  }
}

/** How far in the `side` launcher's `tube` missile is at `now` (ms): 0 empty, 1 home, between while it slides in. */
export function tubeLoad(side: 1 | -1, tube: number, now: number): number {
  const s = sideOf(side)
  const l = loadingOf(s, tube)
  if (l) {
    const x = (now - (l.from + RELOAD_MS - SLIDE_MS)) / SLIDE_MS
    if (!Number.isFinite(x) || x <= 0) return 0
    if (x >= 1) return 1
    return 1 - (1 - x) * (1 - x)
  }
  return isEmpty(s, tube) ? 0 : 1
}
