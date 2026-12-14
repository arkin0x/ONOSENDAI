/**
 * appendLineage.ts - which arrays are another array with items added at its
 * end, known without comparing them item by item (2026-12-14).
 *
 * The owner's chain, several thousand moves and growing: each WALK step made
 * the chain one event longer, and every reader that keeps an answer as the
 * chain grows (the store's parse, the backlog of unsent moves, the commit's
 * diff) first checked that the new array starts with the old one, one item
 * at a time. Each check alone was cheap; together, at every step, they were
 * a pass over the whole chain several times a step, so a long chain walked
 * slower than a fresh one. Arrays are never changed in place here (the store
 * concatenates, lib/events.ts extendChain says the same of a chain), so an
 * array made by appending to another can say so once, where it is made, and
 * every later question is answered by two lookups.
 *
 * | Rule | Why |
 * |---|---|
 * | only `noteAppended` puts an array in a line, where it is made from another | a line is a claim about how the array was built, which nothing can tell later without the pass this saves |
 * | a line is linear: an append to the newest array of its line joins it, an append to any older one starts a new line | two arrays each made from the same one by different appends are not prefixes of each other, and must never read as such |
 * | the newest array of a line is held weakly | a line never keeps an array alive that nothing else holds |
 * | unknown is not no | a pair this module cannot vouch for is compared as before, item by item, by the caller |
 */

interface Line {
  /** The newest array of the line: an append to it continues the line. */
  tip: WeakRef<readonly unknown[]>
}

const lines = new WeakMap<readonly unknown[], { line: Line; length: number }>()

/**
 * `next` was made as `prev` with items added at its end, and neither is ever
 * changed in place. Noted where `next` is made (the store's appends).
 */
export function noteAppended(prev: readonly unknown[], next: readonly unknown[]): void {
  if (next === prev || next.length < prev.length) return
  const known = lines.get(prev)
  let line: Line
  if (known && known.length === prev.length && known.line.tip.deref() === prev) line = known.line
  else {
    // `prev` starts a line of its own: new, or a fork from an older array of a line.
    line = { tip: new WeakRef(prev) }
    lines.set(prev, { line, length: prev.length })
  }
  line.tip = new WeakRef(next)
  lines.set(next, { line, length: next.length })
}

/** `prev` and `item`, appended: a new array, noted as `prev` grown (noteAppended). */
export function appendOne<T>(prev: readonly T[], item: T): T[] {
  const next = prev.concat([item])
  noteAppended(prev, next)
  return next
}

/**
 * Whether `after` is known to begin with every item of `before`, in order:
 * the same array, or both in one line with `before` no longer. False means
 * not known, never "not a prefix": the caller then compares as before.
 */
export function knownPrefix(before: readonly unknown[], after: readonly unknown[]): boolean {
  if (before === after) return true
  const a = lines.get(before)
  if (!a || a.length !== before.length) return false
  const b = lines.get(after)
  return b !== undefined && b.line === a.line && b.length === after.length && a.length <= b.length
}

/**
 * A value folded over an array's items, kept as the array grows: asked of an
 * array that is the last one asked, grown (knownPrefix), only the items added
 * since are read; asked of any other, all of it is, as before. `step` must
 * not change the state it is handed: a state is shared by every array it was
 * reached for. Each scan keeps its own memo, of the last array asked and of
 * every array still alive.
 */
export function growingScan<T, S>(init: S, step: (state: S, item: T, index: number) => S): (arr: readonly T[]) => S {
  // By array and its length: an array some caller does grow in place (a chain being built) is read again, never answered stale.
  const done = new WeakMap<readonly T[], { length: number; state: S }>()
  let last: { arr: WeakRef<readonly T[]>; length: number; state: S } | null = null
  return (arr) => {
    const memo = done.get(arr)
    if (memo !== undefined && memo.length === arr.length) return memo.state
    const prev = last?.arr.deref()
    let state = init
    let from = 0
    if (last && prev && prev.length === last.length && knownPrefix(prev, arr)) { state = last.state; from = last.length }
    for (let i = from; i < arr.length; i++) state = step(state, arr[i], i)
    done.set(arr, { length: arr.length, state })
    last = { arr: new WeakRef(arr), length: arr.length, state }
    return state
  }
}
