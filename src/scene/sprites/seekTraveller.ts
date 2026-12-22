/**
 * seekTraveller.ts - `?traveller` on a preview build: the view is taken to a traveller, about to pass.
 *
 * At "now and then" (DECK-0011 ruling 16) one crosses a phone's screen every 7 minutes on foot, which is long to wait
 * for whoever is judging how they look. So on previews and localhost, never on the production host
 * (lib/blueprint/devGrant.ts previewHost), the address may ask for one:
 *
 *   ?traveller       any of them, another each time the page loads
 *   ?traveller=13    one of class 13 (10 to 15: slow to fast)
 *
 * It is a real one, found with the worker as every other is (lib/sprites/job.ts), and nothing about it is changed: the
 * view goes to where it will be LEAD_S from now, a little under it so that it crosses above the view's own marker and
 * not behind it, and waits there. The address keeps the word, so a reload finds another.
 */

import { previewHost } from '../../lib/blueprint/devGrant'
import { computeTravellers } from '../../lib/sprites/client'
import { T_CLASS_MAX, T_CLASS_MIN } from '../../lib/sprites/constants'
import { pageBlocks } from '../../lib/sprites'
import { MtpBook, positionAt } from '../../lib/sprites/motion'
import { offsetsAt } from '../../lib/sprites/sight'
import type { Traveller } from '../../lib/sprites/traveller'
import { worldNow } from '../../lib/worldClock'
import { spriteViewScale } from '../../hud/SpriteModal'
import { useCyberspace } from '../../store/useCyberspace'

export const TRAVELLER_PARAM = 'traveller'
/** How long before the traveller the view is there: time for the look to arrive and for it to be seen coming. */
export const LEAD_S = 8
/** How far off one is looked for, gibsons: a dozen or so of all classes; and wider when none of the class asked for is that near. */
const LOOKS: readonly number[] = [640, 1100]
const RETRY_MS = 500
/** How far under where it crosses the view is put, cells of the zoom: clear of the marker at the middle of the screen. */
const UNDER = 7

/** What the address asks for: 0 for any class, a class, or null for nothing. */
export function askedTraveller(search: string): number | null {
  let v: string | null
  try { v = new URLSearchParams(search).get(TRAVELLER_PARAM) } catch { return null }
  if (v === null) return null
  const n = Number(v)
  return Number.isInteger(n) && n >= T_CLASS_MIN && n <= T_CLASS_MAX ? n : 0
}

let started = false

/** Take the view to a traveller, when the address of a preview build asks for one. */
export function startSeekTraveller(): void {
  if (started || typeof window === 'undefined' || !previewHost()) return
  const cls = askedTraveller(window.location.search)
  if (cls === null) return
  started = true
  void seek(cls)
}

async function seek(cls: number): Promise<void> {
  const blocks = pageBlocks()
  const mtp = new MtpBook(blocks.time)
  for (;;) {
    await new Promise((r) => setTimeout(r, RETRY_MS))
    const clock = blocks.clock()
    if (clock === null) continue
    mtp.clear()
    const now = Math.floor(worldNow() * 1000)
    const offsets = offsetsAt(now, clock, blocks.hash, mtp)
    // The headers it needs are the scene's own too, and the scene asks for them.
    if (!offsets) continue
    const { position, headPlane } = useCyberspace.getState()
    for (const reach of LOOKS) {
      const answer = await computeTravellers({ plane: headPlane, at: position, reach, points: 1, offsets })
      const found = (answer?.travellers ?? []).filter((t) => cls === 0 || t.n === cls)
      // One picked at random; and where it will be when the view is there.
      const when = Math.floor(worldNow() * 1000) + LEAD_S * 1000
      for (const t of shuffled(found)) {
        const p = positionAt(t, when, clock, blocks.time, blocks.hash, undefined, mtp)
        if (!p || p.hold) continue
        const at = { x: t.bx + BigInt(Math.floor(p.P[0] / 65536)), y: t.by + BigInt(Math.floor(p.P[1] / 65536) - UNDER * 2 ** spriteViewScale(t.n)), z: t.bz + BigInt(Math.floor(p.P[2] / 65536)) }
        if (at.x < 0n || at.y < 0n || at.z < 0n) continue
        useCyberspace.getState().viewAt(at, t.plane, `TRAVELLER, CLASS ${t.n}`, spriteViewScale(t.n))
        return
      }
    }
  }
}

function shuffled(list: readonly Traveller[]): Traveller[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]] }
  return out
}
