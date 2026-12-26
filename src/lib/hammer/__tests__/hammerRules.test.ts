import { describe, expect, it } from 'vitest'
import { HAMMER_AFTER_TAKES, hammerDue, loosenLine, takeRule, takesSeen } from '../hammerRules'

describe('taking a block, by whether it was placed and what is in hand', () => {
  it('natural ground is taken as always, whatever is in hand', () => {
    expect(takeRule(true, null)).toBe('take')
    expect(takeRule(true, 'hammer')).toBe('take')
    expect(takeRule(true, 'compiler')).toBe('take')
  })
  it('a placed block is stuck without the Hammer or the Compiler in hand', () => {
    expect(takeRule(false, null)).toBe('stuck')
  })
  it('a placed block is loosened with the Hammer or the Compiler in hand', () => {
    expect(takeRule(false, 'hammer')).toBe('loosen')
    expect(takeRule(false, 'compiler')).toBe('loosen')
  })
  it('the line names the tool the player has, in the owner\'s words', () => {
    expect(loosenLine('Hammer')).toBe('Use Hammer to loosen a placed block')
    expect(loosenLine('Compiler')).toBe('Use Compiler to loosen a placed block')
  })
})

describe('when the Hammer falls out', () => {
  it('after the third block taken, not before', () => {
    expect(HAMMER_AFTER_TAKES).toBe(3)
    expect(hammerDue({}, 2)).toBe(false)
    expect(hammerDue({}, 3)).toBe(true)
    expect(hammerDue({}, 40)).toBe(true)
  })
  it('never once found, and never with the Compiler', () => {
    expect(hammerDue({ hammer: 'found' }, 9)).toBe(false)
    expect(hammerDue({ compiler: 'made' }, 9)).toBe(false)
    expect(hammerDue({ compiler: 'granted' }, 9)).toBe(false)
  })
  it('takes seen: this device\'s own count, or MINING\'s blocks mined, whichever is more', () => {
    expect(takesSeen(null, 0)).toBe(0)
    expect(takesSeen('2', 0)).toBe(2)
    expect(takesSeen('2', 7)).toBe(7)
    expect(takesSeen('junk', 1)).toBe(1)
    expect(takesSeen('-4', 0)).toBe(0)
  })
})
