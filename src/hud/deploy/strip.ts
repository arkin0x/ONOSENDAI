/**
 * strip.ts - the deploy bar's status line: one line, always there, saying who
 * can find what is being placed or the one thing that is wrong (owner
 * 2026-11-30, the deploy cards). It replaces the warning chip, the past-height
 * paragraph, the fit note, the room chip, the moved-region note, the
 * blueprint note and the bag-too-big sentences. Each message is a short label
 * and a value, in his style; the full sentence it replaced is its tooltip.
 * The highest one wins: red, then the room, then amber, then the rest. One
 * that names a card (`go`) flips to that card when tapped.
 */

/** How a status line reads. */
export type StripTone = 'red' | 'room' | 'amber' | 'cyan' | 'dim'

/** The icon a status line wears (DeployBar maps these to lucide icons). */
export type StripIcon = 'alert' | 'door' | 'users' | 'eye' | 'device' | 'chest' | 'comments' | 'cut' | 'pin'

/** One status line. */
export interface Strip {
  tone: StripTone
  icon: StripIcon
  label: string
  text: string
  /** The whole sentence, for the tooltip and a long press. */
  title?: string
  /** The card that fixes it: a tap on the line flips there. */
  go?: string
}

/** What the status line is worked out from, all of it already known to the bar. */
export interface StripInput {
  /** A portal's SELECT under way: the cursor picks its endpoint (store/portalDraft.ts). */
  selecting?: boolean
  /** A portal too big to go inline in any bag: the deploy's own words (useShards PORTAL_TOO_BIG). */
  portalTooBig?: string | null
  /** A portal's PASTE field holds text that is not a coordinate (store/portalDraft.ts pasteBad). */
  portalPasteBad?: boolean
  /** A custom look over the size limit (the look's own refusal). */
  lookRefusal: string | null
  /** The shard itself too big to hide whole. */
  objectRefusal: string | null
  /** The bag will not hold it: the plain sentence (DeployBar bagTooBigLine) and the deploy's own words. */
  bagRefusal: { line: string; detail: string } | null
  /** The copy lined up on the spot the last one landed on. */
  placedHere: boolean
  /** Sealing into a room of yours: its door's name. */
  roomName: string | null
  /** Sats or an NFT into a room one of whose doors opens to a melody: the two halves of the line that says so. */
  guessable?: { risk: string; safer: string } | null
  /** Left OUTSIDE a room but still at its height, with no other height to go to (the device's limit both ways): the room's name. */
  outsideStuck?: string | null
  /** Aimed into a chest: its name. */
  chestName: string | null
  /** A blueprint card, or a chest with one, kept on this device. */
  cardsLocal: { note: string; until?: string } | null
  /** An EDIT or MOVE leaving its old region. */
  leftRegion: boolean
  /** The model does not fit the region at this height: the fit note's own sentence. */
  cut: string | null
  /** Aimed contents left outside the chest's region, with the tooltip saying so. */
  outside: string | null
  /** The height is one discovery opens on its own (lib/shallowBag.ts), with its tooltip; else the past-height sentence. */
  shallow: boolean
  shallowTitle: string
  pastTitle: string
}

/** The status line for this placement. */
export function stripFor(o: StripInput): Strip {
  if (o.selecting) return { tone: 'cyan', icon: 'pin', label: 'ENDPOINT', text: 'move the cursor, then CONFIRM', title: 'The portal stays where HIDE held it. Move the cursor to where it leads and press CONFIRM; CANCEL goes back to aiming it.', go: 'portal' }
  if (o.portalPasteBad) return { tone: 'red', icon: 'alert', label: 'NOT A COORDINATE', text: '', title: 'Paste a coordinate (its 64 hex) or a /C/ link, or pick another destination. Nothing is hidden until then.', go: 'portal' }
  if (o.portalTooBig) return { tone: 'red', icon: 'alert', label: 'TOO BIG', text: 'a portal goes inline', title: o.portalTooBig, go: 'portal' }
  if (o.lookRefusal) return { tone: 'red', icon: 'alert', label: 'MODEL TOO BIG', text: '', title: o.lookRefusal, go: 'model' }
  if (o.objectRefusal) return { tone: 'red', icon: 'alert', label: 'TOO BIG', text: 'split it into parts', title: o.objectRefusal }
  if (o.bagRefusal) return { tone: 'red', icon: 'alert', label: 'BAG FULL', text: o.roomName ? 'leave it outside' : 'try another height', title: `${o.bagRefusal.line} ${o.bagRefusal.detail}`.trim(), go: o.roomName ? 'room' : 'height' }
  if (o.outsideStuck) return { tone: 'red', icon: 'door', label: 'BESIDE THE DOOR', text: 'no other height here', title: `At ${o.outsideStuck}'s own height, outside it, this lands in the public bag beside the door. This device has no other height to hide it at here.`, go: 'room' }
  if (o.guessable) return { tone: 'amber', icon: 'door', label: o.guessable.risk, text: o.guessable.safer, title: `${o.guessable.risk} ${o.guessable.safer}`, go: 'room' }
  if (o.roomName) return { tone: 'room', icon: 'door', label: 'FOUND BY', text: `whoever opens ${o.roomName}`, title: 'Sealed to this door: only whoever opens it finds this', go: 'room' }
  if (o.placedHere) return { tone: 'dim', icon: 'pin', label: 'PLACED HERE', text: 'move to place another', title: 'The last one is here. Move, or change how it goes out, to place another' }
  if (o.chestName !== null) return { tone: 'cyan', icon: 'chest', label: 'FOR CHEST', text: o.chestName, title: `Signs it here, at this size and pose, for the chest "${o.chestName}". Nothing is published until the chest is hidden.` }
  if (o.cardsLocal) return { tone: 'cyan', icon: 'device', label: 'STAYS ON THIS DEVICE', text: o.cardsLocal.until ?? 'until blueprints go live', title: o.cardsLocal.note }
  if (o.leftRegion) return { tone: 'amber', icon: 'comments', label: 'COMMENTS', text: 'stay at the old place', title: 'Outside its old region: its comments stay at the old place. Reactions come with it.' }
  if (o.cut) return { tone: 'amber', icon: 'cut', label: 'CUT OFF', text: 'part of it, at this height', title: o.cut, go: 'height' }
  if (o.outside) return { tone: 'amber', icon: 'chest', label: 'OUTSIDE', text: 'some of it, at this height', title: o.outside, go: 'height' }
  if (o.shallow) return { tone: 'amber', icon: 'users', label: 'FOUND BY', text: 'anyone viewing here', title: o.shallowTitle }
  return { tone: 'dim', icon: 'eye', label: 'FOUND BY', text: 'whoever knows this spot', title: o.pastTitle }
}
