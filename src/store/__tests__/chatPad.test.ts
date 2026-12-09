import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useChat } from '../useChat'
import { linkChatAndPad, tapScene, usePad } from '../usePad'
import { fingerInput, noteInput } from '../../hooks/useFingerInput'

// The chat dock and the touch controls, where the open dock runs through the
// controls' column (a phone) and where it does not (a desktop).
describe('the chat and the controls take turns', () => {
  let overlap = true
  let unlink: () => void = () => {}

  beforeEach(() => {
    overlap = true
    useChat.setState({ open: false, unread: 0 })
    usePad.setState({ open: true })
    unlink = linkChatAndPad(() => overlap)
  })
  afterEach(() => unlink())

  it('opening the chat puts the controls away', () => {
    useChat.getState().setOpen(true)
    expect(usePad.getState().open).toBe(false)
  })

  it('folding the chat brings the controls back when they were out', () => {
    useChat.getState().setOpen(true)
    expect(usePad.getState().open).toBe(false)
    useChat.getState().setOpen(false)
    expect(usePad.getState().open).toBe(true)
  })

  it('folding the chat leaves the controls away when they were already away', () => {
    usePad.getState().setOpen(false)
    useChat.getState().setOpen(true)
    useChat.getState().setOpen(false)
    expect(usePad.getState().open).toBe(false)
    // and the next time they are out, the chat still puts them away
    usePad.getState().setOpen(true)
    useChat.getState().setOpen(true)
    expect(usePad.getState().open).toBe(false)
  })

  it('a chat that unfolds on its own (a line arrived) is the same as opening it', () => {
    useChat.setState({ open: true })
    expect(usePad.getState().open).toBe(false)
    useChat.setState({ open: false })
    expect(usePad.getState().open).toBe(true)
  })

  it('bringing the controls back while the chat is open folds the chat', () => {
    useChat.getState().setOpen(true)
    usePad.getState().setOpen(true)
    expect(useChat.getState().open).toBe(false)
    expect(usePad.getState().open).toBe(true)
  })

  // arkinox, 2026-10-08: "closing the chat opens the controls even if it was
  // closed before. this should not happen." A tap on the scene while the chat
  // covers the controls is a tap outside the chat: it folds the chat, and the
  // controls come back only if they were out when the chat opened.
  it('a scene tap folds the chat and leaves hidden controls hidden', () => {
    usePad.getState().setOpen(false)
    useChat.getState().setOpen(true)
    tapScene()
    expect(useChat.getState().open).toBe(false)
    expect(usePad.getState().open).toBe(false)
  })

  it('a scene tap folds the chat and brings back controls that were out', () => {
    useChat.getState().setOpen(true)
    tapScene()
    expect(useChat.getState().open).toBe(false)
    expect(usePad.getState().open).toBe(true)
  })

  it('folding by a scene tap leaves nothing behind for the next fold', () => {
    usePad.getState().setOpen(false)
    useChat.getState().setOpen(true)
    tapScene()
    useChat.getState().setOpen(true)
    useChat.getState().setOpen(false)
    expect(usePad.getState().open).toBe(false)
  })

  it('a scene tap with the chat folded toggles the controls as it always has', () => {
    tapScene()
    expect(usePad.getState().open).toBe(false)
    tapScene()
    expect(usePad.getState().open).toBe(true)
  })

  it('on a desktop a scene tap toggles the controls even with the chat open', () => {
    overlap = false
    useChat.getState().setOpen(true)
    tapScene()
    expect(useChat.getState().open).toBe(true)
    expect(usePad.getState().open).toBe(false)
  })

  // Owner, 2026-12-07 (item 25): a click on the scene in VIEW with a mouse folded the controls, leaving the old
  // layout with no HOP HERE, no VIEW to go back and the star and route over CHAT. App passes !fingerInput(), the last
  // input, read at the tap.
  it('a click from a mouse or trackpad never folds the controls', () => {
    overlap = false
    tapScene(true)
    tapScene(true)
    expect(usePad.getState().open).toBe(true)
    useChat.getState().setOpen(true)
    tapScene(true)
    expect(useChat.getState().open).toBe(true)
    expect(usePad.getState().open).toBe(true)
  })

  it('a mouse click in a narrow window still folds a chat over the controls', () => {
    useChat.getState().setOpen(true)
    tapScene(true)
    expect(useChat.getState().open).toBe(false)
    expect(usePad.getState().open).toBe(true)
  })

  // The signal is the last input, live: a touch laptop or an iPad clicked with its trackpad is a mouse, and the same
  // device tapped with a finger folds as a phone does (review of #1206).
  it('the last input decides: a trackpad click keeps the controls out, a finger tap folds them', () => {
    overlap = false
    const tap = (pointerType: 'mouse' | 'touch'): void => { noteInput({ type: 'pointerdown', pointerType }); tapScene(!fingerInput()) }
    tap('mouse')
    expect(usePad.getState().open).toBe(true)
    tap('touch')
    expect(usePad.getState().open).toBe(false)
    tap('touch')
    expect(usePad.getState().open).toBe(true)
    tap('mouse')
    tap('mouse')
    expect(usePad.getState().open).toBe(true)
  })

  it('the controls owe nothing to a chat that was folded by bringing them back', () => {
    useChat.getState().setOpen(true)
    usePad.getState().setOpen(true)
    usePad.getState().setOpen(false)
    useChat.getState().setOpen(true)
    useChat.getState().setOpen(false)
    expect(usePad.getState().open).toBe(false)
  })

  it('where the two do not overlap, neither touches the other', () => {
    overlap = false
    useChat.getState().setOpen(true)
    expect(usePad.getState().open).toBe(true)
    usePad.getState().setOpen(false)
    usePad.getState().setOpen(true)
    expect(useChat.getState().open).toBe(true)
    useChat.getState().setOpen(false)
    expect(usePad.getState().open).toBe(true)
  })

  it('unlinking stops it', () => {
    unlink()
    useChat.getState().setOpen(true)
    expect(usePad.getState().open).toBe(true)
  })
})
