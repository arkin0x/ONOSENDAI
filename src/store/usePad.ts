/**
 * usePad.ts - whether the touch controls are out, and their truce with the chat.
 *
 * The controls used to be a useState in App. They live here now because the
 * chat dock has to reach them: on a phone the unfolded dock runs the full
 * width above the menu button, straight through the controls' column, and the
 * two fought over the same pixels (arkinox, 2026-10-07: "opening chat should
 * close controls so there isn't any fighting").
 */

import { create } from 'zustand'
import { setHoldFolded, useChat } from './useChat'

interface PadState {
  open: boolean
  setOpen: (open: boolean) => void
  toggle: () => void
}

export const usePad = create<PadState>((set, get) => ({
  open: true,
  setOpen: (open) => set({ open }),
  toggle: () => set({ open: !get().open }),
}))

/**
 * Where the unfolded chat dock covers the controls' column. It has to agree
 * with the `max-width: 640px` rule on `.chatdock` in styles.css; wider than
 * that the dock stops short of the column on both layouts.
 */
export const CHAT_COVERS_PAD = '(max-width: 640px)'

// Whether the open dock covers the controls here. Set by linkChatAndPad.
let covers: () => boolean = () => false

/**
 * A tap on open scene. With the chat open over the controls it is a tap
 * outside the chat, so it folds the chat, and the controls come back only if
 * they were out when it opened (arkinox, 2026-10-08: "closing the chat opens
 * the controls even if it was closed before. this should not happen").
 * It used to bring the controls back and let that fold the chat, which
 * brought them back whether or not they had been out. Otherwise, as always,
 * it shows or hides the controls.
 */
/**
 * What says a tap on the scene means something else here, and must not fold
 * the controls or the chat: TERRAIN, where a tap mines (owner, 2026-11-24:
 * "tapping still toggle-collapses the controls panel. disable that in terrain
 * mode"). Set by store/useTerrain.ts; WALK and every other mode keep the fold.
 */
let tapTaken: () => boolean = () => false
export function takeSceneTaps(when: () => boolean): void {
  tapTaken = when
}

/**
 * `mouseOnly`: the tap came from a mouse or a trackpad, not a finger (hooks/useFingerInput.ts fingerInput, the last
 * input: a desktop, a touch laptop or an iPad used with its trackpad). Then a click on the scene folds nothing: a
 * click is how a mouse aims, and the fold left VIEW on the old layout, with no HOP HERE, no VIEW to go back and the
 * star and route over CHAT (owner, 2026-12-07, item 25). An open chat over the controls (a narrow window) still
 * folds, as a click outside it.
 */
export function tapScene(mouseOnly = false): void {
  if (tapTaken()) return
  const chat = useChat.getState()
  if (chat.open && covers()) chat.setOpen(false)
  else if (!mouseOnly) usePad.getState().toggle()
}

/**
 * Where the two overlap, whichever was opened last wins. Opening the chat
 * puts the controls away, and folding it brings them back only if they were
 * out when it opened, so you return to exactly where you were. Bringing the
 * controls back while the chat is open (the CONTROLS chip) folds the chat;
 * a tap on the scene folds it too (tapScene), as a tap outside it. A line
 * that arrives while the controls are out does not unfold the chat at all:
 * it chimes and the chip shows the dot (useChat's holdFolded). Where they do
 * not overlap, neither touches the other. Returns the unsubscribe.
 */
export function linkChatAndPad(overlap: () => boolean): () => void {
  // True while the chat is open and the controls were out when it opened.
  let restore = false
  covers = overlap
  setHoldFolded(() => overlap() && usePad.getState().open)
  const offChat = useChat.subscribe((s, prev) => {
    if (s.open === prev.open) return
    if (s.open) {
      if (!overlap()) return
      restore = usePad.getState().open
      if (restore) usePad.getState().setOpen(false)
    } else if (restore) {
      restore = false
      usePad.getState().setOpen(true)
    }
  })
  const offPad = usePad.subscribe((s, prev) => {
    if (!s.open || prev.open) return
    restore = false
    if (useChat.getState().open && overlap()) useChat.getState().setOpen(false)
  })
  return () => { offChat(); offPad(); setHoldFolded(() => false); covers = () => false }
}
