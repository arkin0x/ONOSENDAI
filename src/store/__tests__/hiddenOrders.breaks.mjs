/**
 * hiddenOrders.breaks.mjs - do the tests still notice when the storage code is broken?
 * Runs them once with the code as it is, then once per fault below, each put in as the file
 * is loaded: nothing on disk is changed. First the random orders (hiddenOrders.test.ts), and
 * for a fault they do not notice hiddenStorage.test.ts. Run by hand after changing the tests,
 * the store (store/hiddenStorage.ts), the database (lib/hiddenDb.ts) or the rules
 * (lib/shutLog.ts):
 *
 *   node src/store/__tests__/hiddenOrders.breaks.mjs        (ORDERS=<n>, 1,500 if not given)
 *   node src/store/__tests__/hiddenOrders.breaks.mjs log    (only the faults with "log" in their name)
 *
 * A move or a confirm that is not checked at all belongs to hiddenStorage.test.ts, which
 * damages every read: rows or secrets not compared, and a confirm that does nothing.
 *
 * Ends with 1 if a fault goes unnoticed, or if its line is no longer in the code: then
 * write the same fault for the code as it is now, do not take it out.
 */
import { startVitest } from 'vitest/node'

const DB = 'src/lib/hiddenDb.ts'
const STORE = 'src/store/hiddenStorage.ts'
const LOG = 'src/lib/shutLog.ts'
const FAULTS = [
  ['changes made after a row was put back are lost on the move', DB, [['      r.put({ ...record, pending: true })', '      if (off?.pending) record = rows.find((x) => rowId(x.record) === rowId(record)).record\n      r.put({ ...record, pending: true })']]],
  ['an old door secret goes over a newer one', DB, [['if (open(await request(s.get([rec.owner, rec.doorId]))))', 'if (open(await request(s.get([rec.owner, rec.doorId]))) || true)']]],
  ['closed doors are not moved', DB, [['if (open(await request(m.get(key))))', 'if (false)']]],
  ["rows of nobody's are not moved", STORE, [['    const owner = provenOwner(d)\n', '    if (bucket === UNCLAIMED) return\n    const owner = provenOwner(d)\n']]],
  ["the list's order is lost", STORE, [['key: rowKey(d), seq: i, json', 'key: rowKey(d), seq: -i, json'], ['key: rowKey(d), seq: seq++', 'key: rowKey(d), seq: -seq++']]],
  ['the mark of a secret only said by another door is lost', STORE, [['secret, ...(said?.[owner]?.[doorId] ? { onlySaid: true as const } : {})', 'secret']]],
  ['marks come off before the session is decided', STORE, [["    if (expired) { d.close(); return 'local' }\n    // More than once", "    await confirm(d, added).catch(() => undefined)\n    if (expired) { d.close(); return 'local' }\n    // More than once"]]],
  ['a write the database refused is called saved', STORE, [['  putBack(batch)\n  const trouble', '  if (err) return SAVED\n  const trouble']]],
  ['other tabs are not told', STORE, [['    const c = channel ?? new', '    if (rows) return\n    const c = channel ?? new']]],
  ['what was taken off is forgotten', DB, [['tx.objectStore(TOMBSTONES).put({ ...c.del, at: Date.now() })', 'void 0']]],
  ["a bag's fields go to another bag's row", LOG, [["PLACE.includes(f) ? moves || (here && wins(f)) : wins(f)", "wins(f)"]]],
  ["the log always wins a field", LOG, [["return set[f].at <= now && set[f].at > there", "return true"]]],
  ["a time in the future wins", LOG, [["set[f].at <= now && set[f].at > there", "set[f].at > there"]]],
  ["a removal always wins", LOG, [["same && r.gone.at <= now && r.gone.at > newest", "same"]]],
  ["the app's removal of a changed row counts", LOG, [["let same = deletedByPlayer", "let same = true"]]],
  ["the app's own fields beat a removal", LOG, [[".filter(([f]) => !deletedByPlayer || !BY_ITSELF.includes(f))", ""]]],
  ["an older edit undoes a removal", LOG, [["  if (r.gone && r.gone.at > at) return\n", ""]]],
  ["an older removal undoes an edit", LOG, [["  if ((r.whole?.at ?? 0) > at || Object.entries(r.set ?? {}).some(([f, e]) => e.at > at && !BY_ITSELF.includes(f))) return\n", ""]]],
  ["removed comes back", LOG, [["if (!r.whole || (removed !== undefined && !(r.whole.at <= now && (r.whole.at > removed || removed > now))))", "if (!r.whole)"]]],
  ["moved without all of its place", LOG, [["  if (fields.includes('lookupId')) for", "  if (false) for"]]],
  ["played again from the damaged copy", DB, [["{ ...unmarked<RowRecord>(here), ...here.before }", "{ ...unmarked<RowRecord>(here) }"]]],
  ["a row from a play that was not compared, taken off since, stays", DB, [["if (here && !rec && !out.put)", "if (false as boolean)"]]],
  ["what did not go in is dropped", DB, [["    if (out.aside) m.put", "    if (false as boolean) m.put"]]],
  ["played and not compared", STORE, [["throw new Error('a change did not read back')", "void 0"]]],
  ["the last read not compared", STORE, [["      compare(played)\n", ""]]],
  ["other tabs are not told what was played", STORE, [["    tell(Object.values(log.rows)", "    if (false as boolean) tell(Object.values(log.rows)"]]],
  ["a log that did not fit is no failure", STORE, [["let ok = writeShut(onError)", "writeShut(); let ok = true"]]],
  ["the log cleared though more came", STORE, [["if (JSON.stringify(left[part][id]) === JSON.stringify(disk[part][id])) delete", "delete"]]],
  ["the log starts only when this session used the database", STORE, [["    try { localStorage.setItem(MOVED_KEY, '1') } catch { /* no room: the next load */ }\n", ""]]],
  ["an older edit replaces a newer one", LOG, [["const goes = fields.filter((f) => !stands(f))", "const goes = fields"]]],
  ["a bag's fields go by their own times", LOG, [["    : moved ? (place?.at ?? 0) > at\n", "    : moved ? (set[f]?.at ?? 0) > at\n"]]],
  ["a row put back has no time of its own", STORE, [[": { [WHOLE]: at }", ": undefined"]]],
  ["an older door secret from the log wins", DB, [["here.at !== undefined && (here.at >= at || at > now))", "false)"]]],
  ['what is saved while the log is played is lost', STORE, [['const mine = [...edits]', 'const mine = edits'], ['edits = edits.filter((f) => !mine.includes(f))', 'edits = edits.slice(mine.length)']]],
  ['changed there and back in the database counts as not changed', LOG, [['return !(there <= now && there > set[f].at)', 'return true']]],
  ["a door secret's time in the future wins", DB, [['(here.at >= at || at > now)', '(here.at >= at)']]],
  ['a time in the future in the database keeps a row from being taken off', LOG, [['all.filter((t) => t <= now)', 'all']]],
  ['what was taken off before the first move counts as taken off now', DB, [['at: 0, pending: true', 'at: Date.now(), pending: true']]],
  ['an old list takes off what the log put back', STORE, [['if (r.whole && held.has(rowId(r))) notTakenOff', 'if (false as boolean) notTakenOff']]],
  ['the log is cleared by what this tab made of it', STORE, [['=== JSON.stringify(disk[part][id])', '=== JSON.stringify(log[part][id])']]],
  ['a change to what it is already has no time', LOG, [['{ if (goes) newer(f, e.at); continue }', 'continue']]],
  ['a move that is over keeps a bag out', LOG, [['if (place && !moved && place.at < at', 'if ((false as boolean) && place && !moved && place.at < at']]],
  ['a change made before the database has opened is not in the log', STORE, [["return mode === 'pending' || logs()", 'return logs()']]],
  ['a bag published since goes back to an older one', LOG, [['moves || (here && wins(f))', 'moves || (here && (!!set.lookupId || wins(f)))']]],
  ['a move the log was not sure of is forgotten', LOG, [['    Object.assign(set, r.over)\n', '']]],
  ['a move the log was not sure of always stands', LOG, [['if (over <= now && over > Math.max(times.lookupId ?? 0, times[WHOLE] ?? 0, set.lookupId?.at ?? 0))', 'if (over > 0)']]],
  ['only the last round played is compared as played', STORE, [['      const round = await playLog(d)\n', '      const round = await playLog(d)\n      Object.assign(played, { rows: {}, closed: {}, secrets: {} })\n']]],
  ['a time in the future in the database keeps a row from being put back', LOG, [['(r.whole.at > removed || removed > now)', '(r.whole.at > removed)']]],
]

process.env.ORDERS ??= '1500'

const ORDERS_TEST = 'src/store/__tests__/hiddenOrders.test.ts'
/** What no order makes: a clock in the future. Asked only about a fault the orders do not notice. */
const CHOSEN_TEST = 'src/store/__tests__/hiddenStorage.test.ts'

async function passes(file, changes, test = ORDERS_TEST) {
  const missing = new Set(changes)
  const broken = {
    name: 'broken-on-purpose',
    enforce: 'pre',
    transform(code, id) {
      if (!file || !id.split('?')[0].endsWith(file)) return null
      for (const c of changes) if (code.split(c[0]).length === 2) { code = code.replace(c[0], () => c[1]); missing.delete(c) }
      return { code, map: null }
    },
  }
  const vitest = await startVitest('test', [test], { watch: false, maxWorkers: 1, reporters: [{}], silent: true }, { plugins: [broken] })
  const modules = vitest.state.getTestModules()
  const ok = modules.length === 1 && modules[0].ok()
  await vitest.close()
  process.exitCode = 0
  return { ok, missing: missing.size > 0 }
}

let bad = 0
const say = (good, name, what) => { if (!good) bad++; console.log(`${good ? 'ok ' : 'BAD'}  ${name}: ${what}`) }
for (const test of [ORDERS_TEST, CHOSEN_TEST]) {
  const { ok } = await passes(null, [], test)
  say(ok, `the code as it is, ${test.split('/').pop()}`, ok ? 'passes' : 'fails')
}
for (const [name, file, changes] of FAULTS.filter(([n]) => new RegExp(process.argv[2] ?? '').test(n))) {
  const { ok, missing } = await passes(file, changes)
  const chosen = ok && !missing && !(await passes(file, changes, CHOSEN_TEST)).ok
  say(!missing && (!ok || chosen), name, missing ? 'its line is not in the code any more' : !ok ? 'noticed' : chosen ? 'noticed by hiddenStorage.test.ts' : 'NOT NOTICED')
}
process.exit(bad ? 1 : 0)
