import { describe, expect, it } from 'vitest'
import { COMPILER_ID, HAMMER_ID, emptyInventory, isStrikingTool, ownsHammer, tidyInventory, withCompiler, withHammer, withoutCompiler, type Inventory } from '../terrainDb'
import { isTool, ownsTool, withSlotId } from '../hotbarSlots'

const withBlocks = (...ids: number[]): Inventory => {
  const inv = emptyInventory()
  ids.forEach((id, i) => { inv.hotbar[i] = id; inv.counts[id] = 3 })
  return inv
}

describe('the Hammer as a tool', () => {
  it('is a tool, and a striking one, as the Compiler is', () => {
    expect(isTool(HAMMER_ID)).toBe(true)
    expect(isStrikingTool(HAMMER_ID)).toBe(true)
    expect(isStrikingTool(COMPILER_ID)).toBe(true)
    expect(isStrikingTool(1)).toBe(false)
  })

  it('nobody starts with it', () => {
    const inv = emptyInventory()
    expect(ownsHammer(inv)).toBe(false)
    expect(inv.hotbar).not.toContain(HAMMER_ID)
  })

  it('found, it joins the bar in slot 1, the blocks one along, the chosen slot following its block', () => {
    const inv = { ...withBlocks(2, 3, 4), slot: 1 }
    const out = withHammer(inv)
    expect(out.hammer).toBe('found')
    expect(out.hotbar.slice(0, 4)).toEqual([HAMMER_ID, 2, 3, 4])
    expect(out.slot).toBe(2)
    expect(ownsHammer(out)).toBe(true)
    expect(ownsTool(out, HAMMER_ID)).toBe(true)
  })

  it('found again, nothing moves', () => {
    const once = withHammer(withBlocks(2))
    const moved = withSlotId(once, HAMMER_ID, 5)
    expect(withHammer(moved)).toBe(moved)
  })

  it('with the Compiler yours it is only noted, never on the bar', () => {
    const inv = withCompiler(withBlocks(2, 3))
    const out = withHammer(inv)
    expect(out.hammer).toBe('found')
    expect(out.hotbar).not.toContain(HAMMER_ID)
    expect(ownsHammer(out)).toBe(false)
    expect(ownsTool(out, HAMMER_ID)).toBe(false)
  })

  it('the Compiler made takes the Hammer slot, and nothing else moves', () => {
    const inv = withSlotId(withHammer(withBlocks(2, 3, 4)), HAMMER_ID, 3)
    const before = inv.hotbar
    const out = withCompiler(inv)
    expect(out.hotbar).not.toContain(HAMMER_ID)
    expect(out.hotbar.indexOf(COMPILER_ID)).toBe(before.indexOf(HAMMER_ID))
    expect(out.hotbar.filter((id) => id !== COMPILER_ID)).toEqual(before.filter((id) => id !== HAMMER_ID))
    expect(ownsHammer(out)).toBe(false)
  })

  it('a preview Compiler switched off gives the Hammer its slot back', () => {
    const granted = withCompiler(withHammer(withBlocks(2, 3)), 'granted')
    const out = withoutCompiler(granted)
    expect(out.compiler).toBeUndefined()
    expect(out.hotbar[0]).toBe(HAMMER_ID)
    expect(ownsHammer(out)).toBe(true)
  })

  it('is kept as saved, and read back where it was', () => {
    const inv = withHammer(withBlocks(2, 3))
    const back = tidyInventory(JSON.parse(JSON.stringify(inv)))
    expect(back.hammer).toBe('found')
    expect(back.hotbar).toEqual(inv.hotbar)
  })

  it('a saved Hammer slot is dropped when the Compiler is yours, or when it was never found', () => {
    const saved = { ...withBlocks(2), hotbar: [HAMMER_ID, 2, 0, 0, 0, 0, 0, 0, 0] }
    expect(tidyInventory(saved).hotbar[0]).toBe(0)
    expect(tidyInventory({ ...saved, hammer: 'found', compiler: 'made' }).hotbar[0]).toBe(0)
    expect(tidyInventory({ ...saved, hammer: 'found' }).hotbar[0]).toBe(HAMMER_ID)
    expect(tidyInventory({ ...saved, hammer: 'other' }).hammer).toBeUndefined()
  })
})
