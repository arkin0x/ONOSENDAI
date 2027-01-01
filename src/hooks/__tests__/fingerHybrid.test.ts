/**
 * A touch screen laptop (owner, 2027-01-01: "even though I have a touch screen laptop I can't use the touch screen
 * controls on my laptop"): a device with a fine main pointer and a touch screen too switches to the finger's controls on
 * the first touch, stays there through the cursor jump and trackpad twitch right after it, and goes back to the keys on
 * a real mouse press, or a move once the touch is past.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { fingerInput, MOUSE_AFTER_TOUCH_MS, noteInput, setFingerInput } from '../useFingerInput'

afterEach(() => setFingerInput(false))

describe('a hybrid laptop: fine pointer and a touch screen', () => {
  it('starts on the keys, goes to the fingers on the first touch, ignores the cursor jump after it', () => {
    setFingerInput(false)
    noteInput({ type: 'pointermove', pointerType: 'mouse' }, 1000)
    expect(fingerInput()).toBe(false)
    noteInput({ type: 'pointerdown', pointerType: 'touch' }, 2000)
    expect(fingerInput()).toBe(true)
    // The cursor moved to where the finger lifted, and a palm on the trackpad: still the finger's.
    noteInput({ type: 'pointermove', pointerType: 'mouse' }, 2000 + 30)
    noteInput({ type: 'pointermove', pointerType: 'mouse' }, 2000 + MOUSE_AFTER_TOUCH_MS - 1)
    expect(fingerInput()).toBe(true)
    // Past it, the mouse moving is the mouse again.
    noteInput({ type: 'pointermove', pointerType: 'mouse' }, 2000 + MOUSE_AFTER_TOUCH_MS + 1)
    expect(fingerInput()).toBe(false)
  })
  it('a mouse press switches at once, even right after a touch; a pen counts as a finger', () => {
    noteInput({ type: 'pointerdown', pointerType: 'pen' }, 5000)
    expect(fingerInput()).toBe(true)
    noteInput({ type: 'pointerdown', pointerType: 'mouse' }, 5010)
    expect(fingerInput()).toBe(false)
  })
})
