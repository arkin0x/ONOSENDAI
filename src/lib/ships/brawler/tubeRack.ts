/**
 * tubeRack.ts - the missiles sitting in the Brawler's tubes (owner, 2026-12-28: "the missiles still dont look like they
 * are coming out of the tubes. the pointy missiles in the tubes never change"), as plain numbers. The pointy missiles in
 * the tubes are the swarm pod's ammo: a launch takes the next tube in a fixed order (the middle first, then round; the
 * sides take turns, as useSwarm's barrage does) and its missile leaves it; an empty tube stays empty a moment, then the
 * tubes load again one at a time, each with a short slide in, while the pod has missiles for them. The pod has no reload
 * time of its own, so these are the coordinator's: a tube waits RELOAD_WAIT_MS, then takes RELOAD_MS, its last SLIDE_MS
 * the slide in. Drawn by tubeMissiles.ts, from the seat and from behind.
 *
 * | When | A tube |
 * |---|---|
 * | a launch takes it (claimTube) | empty at once: its missile is the one flying |
 * | the pod has a missile for it, its turn in the line of empty tubes, RELOAD_WAIT_MS after it emptied | loading, sliding in over the last SLIDE_MS |
 * | no pod docked, or the pod has fewer missiles than tubes | the tubes past the pod's count stay empty, the last in the firing order first |
 */

/** Tubes in a launcher. */
export const TUBES = 7
/** How long an emptied tube stays empty before its reload may begin, ms. */
export const RELOAD_WAIT_MS = 250
/** One tube's reload, ms: the launcher loads one tube at a time. */
export const RELOAD_MS = 280
/** The slide in at the end of a reload, ms. */
export const SLIDE_MS = 180

interface Side {
  /** The tube the next launch takes. */
  next: number
  /** The empty tubes in the order they emptied, and when (ms). */
  empty: Array<{ tube: number; at: number }>
  /** The tube loading now and when its reload began (ms), or null. */
  loading: { tube: number; from: number } | null
  /** The tube the last launch took. */
  last: number
}

const newSide = (): Side => ({ next: 0, empty: [], loading: null, last: 0 })
/** The right launcher's (side 1), then the left's (side -1). */
export const tubeRack = { right: newSide(), left: newSide() }

const sideOf = (side: 1 | -1): Side => (side > 0 ? tubeRack.right : tubeRack.left)
const isEmpty = (s: Side, tube: number): boolean => s.empty.some((e) => e.tube === tube)

/** Every tube loaded, the next launch from the middle tube of each side (a pod docked anew, or for tests). */
export function fillRack(): void {
  for (const s of [tubeRack.right, tubeRack.left]) { s.next = 0; s.empty = []; s.loading = null; s.last = 0 }
}

/** A launch from the `side` launcher at `now` (ms): the next tube in the order, its missile gone. Returns the tube. */
export function claimTube(side: 1 | -1, now: number): number {
  const s = sideOf(side)
  const tube = ((Math.floor(s.next) % TUBES) + TUBES) % TUBES
  s.next = (tube + 1) % TUBES
  s.last = tube
  if (s.loading?.tube === tube) s.loading = null
  if (!isEmpty(s, tube)) s.empty.push({ tube, at: now })
  return tube
}

/** The tube the `side` launcher's last launch took. */
export const lastTube = (side: 1 | -1): number => sideOf(side).last

/** The tubes with a missile in them or on its way in, both sides. */
const held = (): number => 2 * TUBES - tubeRack.right.empty.length - tubeRack.left.empty.length

/**
 * The rack at `now` (ms), holding no more missiles than the pod's `missiles`: finished reloads done, the next begun
 * where the pod has a missile for it. Tubes over the pod's count are emptied, the last in the firing order first.
 */
export function stepRack(now: number, missiles: number): void {
  const have = Number.isFinite(missiles) ? Math.max(0, Math.floor(missiles)) : 0
  for (const s of [tubeRack.right, tubeRack.left]) {
    if (s.loading && now >= s.loading.from + RELOAD_MS) s.loading = null
  }
  // More in the tubes than the pod holds (it was spent elsewhere, or it is nearly empty): the tubes furthest from
  // their turn go empty, a side at a time, the side with more first.
  let over = held() - have
  for (let guard = 0; over > 0 && guard < 2 * TUBES; guard++) {
    const s = tubeRack.right.empty.length <= tubeRack.left.empty.length ? tubeRack.right : tubeRack.left
    let tube = -1
    for (let k = TUBES - 1; k >= 0 && tube < 0; k--) { const t = (s.next + k) % TUBES; if (!isEmpty(s, t)) tube = t }
    if (tube < 0) break
    if (s.loading?.tube === tube) s.loading = null
    s.empty.push({ tube, at: -Infinity })
    over--
  }
  for (const s of [tubeRack.right, tubeRack.left]) {
    if (s.loading || s.empty.length === 0) continue
    // A missile for it: what the pod holds over what the tubes hold already.
    if (held() >= have) continue
    const first = s.empty[0]
    if (now < first.at + RELOAD_WAIT_MS) continue
    s.empty.shift()
    s.loading = { tube: first.tube, from: now }
  }
}

/** How far in the `side` launcher's `tube` missile is at `now` (ms): 0 empty, 1 home, between while it slides in. */
export function tubeLoad(side: 1 | -1, tube: number, now: number): number {
  const s = sideOf(side)
  if (s.loading?.tube === tube) {
    const x = (now - (s.loading.from + RELOAD_MS - SLIDE_MS)) / SLIDE_MS
    if (!Number.isFinite(x) || x <= 0) return 0
    if (x >= 1) return 1
    return 1 - (1 - x) * (1 - x)
  }
  return isEmpty(s, tube) ? 0 : 1
}
