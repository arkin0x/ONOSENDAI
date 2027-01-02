/**
 * CompassChip.tsx - the face every chip under the compass wears: RIGHT SHIP / LOCK UPRIGHT / LOCKED
 * (hud/RightShipButton.tsx) and RECENTER (hud/RecentreButton.tsx).
 *
 * Owner, 2027-01-02: "lock upright and recenter buttons overlapping and different sizes". One face for both, so they are
 * one set: the icon on the left, the word, and with a mouse the key (styles.css .compasschip). Every word any of them
 * can say sits in one cell and every key in another, the ones not shown kept for their width, so each chip is as wide
 * as the widest in every state, and the two are as wide as each other wherever both stand.
 */

import type { LucideIcon } from 'lucide-react'

/** Every word a chip under the compass can show. */
export const CHIP_WORDS = ['RIGHT SHIP', 'LOCK UPRIGHT', 'LOCKED', 'RECENTER'] as const
/** Every key one can print (with a mouse only). */
export const CHIP_KEYS = ['CTRL', '0'] as const

export function CompassChipFace({ icon: Icon, word, keyName }: {
  icon: LucideIcon
  word: (typeof CHIP_WORDS)[number]
  keyName: (typeof CHIP_KEYS)[number]
}): JSX.Element {
  return (
    <>
      <Icon className="compasschip__icon" size={12} strokeWidth={2} aria-hidden="true" />
      <span className="compasschip__words" aria-hidden>
        {CHIP_WORDS.map((w) => <span key={w} className={w === word ? 'compasschip__word' : 'compasschip__word is-spare'}>{w}</span>)}
      </span>
      <span className="compasschip__keys" aria-hidden>
        {CHIP_KEYS.map((k) => <kbd key={k} className={k === keyName ? 'compasschip__key' : 'compasschip__key is-spare'}>{k}</kbd>)}
      </span>
    </>
  )
}
