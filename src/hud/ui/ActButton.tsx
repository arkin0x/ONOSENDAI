/**
 * ActButton: SAVED's action button (terrain/SavedChunks.tsx TARGET, GLYPH, VIEW), shared so a blueprint row in the
 * BAG wears the very same one (owner, 2026-12-25: "id rather have proper buttons always shown for what is available.
 * i like the buttons on saved chunks and places"). The house chamfer (cham-btn), a lucide icon and one short word.
 * On a row, a 44px column with the icon over the word (on a phone, a short share of a line under the row with the icon
 * beside the word); otherwise half a row. `on`: lit, as a TARGET set; `kept`: gold, as a GLYPH with its cairn;
 * `extra`: more classes (a blueprint row's DELETE is red).
 */
import type { LucideIcon } from 'lucide-react'

export function ActButton({ icon: Icon, word, label, title, row, on, kept, expanded, busy, disabled, extra, onPress }: { icon: LucideIcon; word: string; label: string; title: string; row?: boolean; on?: boolean; kept?: boolean; expanded?: boolean; busy?: boolean; disabled?: boolean; extra?: string; onPress: () => void }): JSX.Element {
  return (
    <button
      type="button"
      className={`cham-btn saved-act ${row ? 'saved-act--row' : 'saved-act--main'}${on ? ' is-on' : ''}${kept ? ' is-kept' : ''}${busy ? ' is-busy' : ''}${extra ? ` ${extra}` : ''}`}
      onClick={onPress}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-pressed={on === undefined || expanded !== undefined ? undefined : on}
      aria-expanded={expanded}
      aria-label={label}
      title={title}
    >
      <Icon size={row ? 16 : 18} strokeWidth={2.25} aria-hidden /><span className="saved-act__word">{word}</span>
    </button>
  )
}
