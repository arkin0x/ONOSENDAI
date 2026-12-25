/**
 * GameMark.tsx - the game's own logo where a blueprint names its maker: the game's cards wear the mark, never the
 * word, so a player who calls themselves ONOSENDAI still reads as a name in words and never as the game (owner,
 * 2026-12-25). public/logo.png, as the menu and EXAMINE's head show it, one line of the words around it tall; its
 * box is kept before the picture loads (styles.css .bp-gamemark).
 */
export function GameMark(): JSX.Element {
  return <img className="bp-gamemark" src="/logo.png" alt="ONOSENDAI" width={1969} height={354} decoding="async" draggable={false} />
}
