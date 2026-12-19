/**
 * swarmTunePlace.test.ts - the preview's swarm tuning panel placed top left under the chips (owner, 2026-12-18: "move
 * the missile settings on preview up under the chips. it's overlapping the wasd"): its top just under the chips'
 * column, pushed past anything in its way, its card's foot just over the first control below it across its width, and
 * the Fly on slider (3 to 32, 16 by default) beside Scatter and Salvage.
 */

import { describe, expect, it } from 'vitest'
import { TUNE_GAP, placeTune, type Box } from '../SwarmTuningPanel'
import { TUNING_SLIDERS, useSwarmTuning } from '../../lib/swarm/swarmTuning'
import { FLY_ON_CELLS } from '../../lib/swarm/swarmRules'

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom })

describe('the tuning panel\'s place', () => {
  // A phone, 390x844: the chips' column 8..156 wide down to 142, the minimap top right, the MOVE pad from 492, JUMP.
  const chips = box(8, 12, 156, 142)
  const phone = [box(250, 12, 378, 140), box(0, 492, 136, 711), box(254, 584, 318, 648), box(0, 745, 390, 844)]

  it('starts just under the chips, at their left, its foot over the MOVE pad', () => {
    const at = placeTune(chips, phone, 296, 844)
    expect(at.left).toBe(8)
    expect(at.top).toBe(142 + TUNE_GAP)
    expect(at.foot).toBe(492 - TUNE_GAP)
  })

  it('pushed down past a control in its way at the top; a wide desktop with nothing below runs to the screen\'s foot less the gap', () => {
    const at = placeTune(chips, [box(100, 130, 200, 180)], 296, 844)
    expect(at.top).toBe(180 + TUNE_GAP)
    const desk = placeTune(box(16, 12, 164, 172), [box(1264, 12, 1424, 172)], 296, 900)
    expect(desk.top).toBe(172 + TUNE_GAP)
    expect(desk.foot).toBe(900 - TUNE_GAP)
  })

  it('a control beside it, not across its width, does not stop it', () => {
    const at = placeTune(chips, [box(320, 300, 380, 360)], 296, 844)
    expect(at.foot).toBe(844 - TUNE_GAP)
  })

  it('the Fly on slider: 3 to 32 cells, 16 by default', () => {
    const s = TUNING_SLIDERS.find((x) => x.key === 'flyOn')!
    expect([s.label, s.min, s.max, s.step]).toEqual(['Fly on', 3, 32, 1])
    expect(FLY_ON_CELLS).toBe(16)
    expect(useSwarmTuning.getState().flyOn).toBe(16)
  })
})
