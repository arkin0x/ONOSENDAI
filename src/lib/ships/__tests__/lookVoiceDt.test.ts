/**
 * lookVoiceDt.test.ts - the frame's seconds reach a ship's voice through LOOK's wrapper (looks.ts wire): the Cyber
 * Hornet's eases ACCEL's spool and times how long it has been in the air by them (hornet/hornetVoice.ts). Dropped, the
 * spool never left 0 (ACCEL held was never heard) and a landing was never heard either.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../looks'
import { shipFlight, shipLook } from '../flight'
import { hornetSound } from '../hornet/hornetVoice'
import { HORNET_KINDS } from '../shipDef'

afterEach(() => { vi.restoreAllMocks() })

describe("a ship's voice is told the frame's seconds", () => {
  it('every Hornet colorway passes dt on to its voice', () => {
    const update = vi.spyOn(hornetSound, 'update')
    for (const k of HORNET_KINDS) {
      update.mockClear()
      shipLook(k.id).sound!.update(shipFlight, 0.016)
      expect(update, k.id).toHaveBeenCalledTimes(1)
      expect(update.mock.calls[0][1], k.id).toBe(0.016)
    }
  })
})
