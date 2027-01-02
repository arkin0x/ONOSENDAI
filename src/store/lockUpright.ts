/**
 * lockUpright.ts - LOCK UPRIGHT (owner, 2027-01-01: "Instead of the Right Ship going away when pressed, it should become
 * a 'Lock Upright' button. Pressing it shows it toggled on and the ship returns to using the Y+ gimbal rotation where up
 * and down are its extreme limits. If Lock Upright isn't on, then full quaternion rotation is enabled"; and "pressing
 * RIGHT SHIP rights your ship as it does today. the button turns to unlocked LOCK UPRIGHT white, and pressing again
 * locks and turns to gold").
 *
 * | | |
 * |---|---|
 * | on | a ship that flies turns about the world's up and pitches no further than straight up or straight down, never rolled (store/shipAttitude.ts shipGimbalTurn, shipLevelStep) |
 * | off | the whole attitude, no limit (store/shipAttitude.ts shipTurn), as before |
 * | kept | per identity on this device (localStorage `onosendai:lock-upright:<pubkey>`), and on your other devices in your private player record (store/playerLists.ts section `lu`) |
 * | merge | the record keeps when it was last turned on and when last turned off, each the latest of any device: the later of the two wins |
 *
 * The button is hud/RightShipButton.tsx (RIGHT SHIP while tipped and unlocked, LOCK UPRIGHT otherwise).
 */

import { create } from 'zustand'

/** When the lock was last turned on and last turned off (ms), as the record carries them. */
export interface LockMarks { on?: number; off?: number }

const KEY = (me: string): string => `onosendai:lock-upright:${me}`
const isTime = (t: unknown): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0 && t < 1e14

const clean = (v: unknown): LockMarks => {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  return { ...(isTime(o.on) ? { on: Math.floor(o.on) } : {}), ...(isTime(o.off) ? { off: Math.floor(o.off) } : {}) }
}

/** On when it was turned on after it was last turned off. */
export const lockIsOn = (m: LockMarks): boolean => (m.on ?? 0) > (m.off ?? 0)

/** The marks kept on this device for `me`. */
export function lockUprightFor(me: string): LockMarks {
  try { return clean(JSON.parse(localStorage.getItem(KEY(me)) ?? '{}')) } catch { return {} }
}

function keep(me: string, m: LockMarks): boolean {
  try { localStorage.setItem(KEY(me), JSON.stringify(m)); return true } catch { return false }
}

export const useLockUpright = create<{ me: string; on: boolean }>(() => ({ me: '', on: lockIsOn(lockUprightFor('')) }))

/** Whether the lock is on for the identity on screen. */
export const lockUprightOn = (): boolean => useLockUpright.getState().on

/** Another identity on screen: its own choice. */
export function showLockUprightFor(me: string): void {
  useLockUpright.setState({ me, on: lockIsOn(lockUprightFor(me)) })
}

/** Turn the lock on or off for the identity on screen, marked `now` (always after any mark it already has). */
export function setLockUpright(on: boolean, now: number = Date.now()): void {
  const { me } = useLockUpright.getState()
  const m = lockUprightFor(me)
  if (lockIsOn(m) !== on || (m.on === undefined && m.off === undefined)) {
    const at = Math.max(Math.floor(now), (m.on ?? 0) + 1, (m.off ?? 0) + 1)
    keep(me, on ? { ...m, on: at } : { ...m, off: at })
  }
  if (useLockUpright.getState().on !== on) useLockUpright.setState({ on })
}

/** Another device's marks (the player record): each the later of the two, and the lock as that leaves it. */
export function adoptLockUpright(me: string, remote: unknown): void {
  const theirs = clean(remote)
  const mine = lockUprightFor(me)
  const next: LockMarks = { ...mine }
  if (theirs.on !== undefined && theirs.on > (mine.on ?? 0)) next.on = theirs.on
  if (theirs.off !== undefined && theirs.off > (mine.off ?? 0)) next.off = theirs.off
  if (next.on === mine.on && next.off === mine.off) return
  if (!keep(me, next)) return
  const s = useLockUpright.getState()
  if (s.me === me && s.on !== lockIsOn(next)) useLockUpright.setState({ on: lockIsOn(next) })
}

/** For tests: forget it. */
export function resetLockUprightForTest(): void {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('onosendai:lock-upright:')) localStorage.removeItem(k) } catch { /* none */ }
  useLockUpright.setState({ me: '', on: false })
}
