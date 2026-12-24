/**
 * hiddenOrders.breaks.mjs - does hiddenOrders.test.ts still notice when the storage code is
 * broken? Runs it once with the code as it is, then once per fault below, each put in as the
 * file is loaded: nothing on disk is changed. Run by hand after changing the test, the store
 * (store/hiddenStorage.ts) or the database (lib/hiddenDb.ts):
 *
 *   node src/store/__tests__/hiddenOrders.breaks.mjs        (ORDERS=<n>, 1,500 if not given)
 *
 * Ends with 1 if a fault goes unnoticed, or if its line is no longer in the code: then
 * write the same fault for the code as it is now, do not take it out.
 */
import { startVitest } from 'vitest/node'

const DB = 'src/lib/hiddenDb.ts'
const STORE = 'src/store/hiddenStorage.ts'
const FAULTS = [
  ['changes made after a row was put back are lost on the move', DB, [['      r.put({ ...record, pending: true })', '      if (off?.pending) record = rows.find((x) => rowId(x.record) === rowId(record)).record\n      r.put({ ...record, pending: true })']]],
  ['an old door secret goes over a newer one', DB, [['if (open(await request(s.get([rec.owner, rec.doorId]))))', 'if (open(await request(s.get([rec.owner, rec.doorId]))) || true)']]],
  ['closed doors are not moved', DB, [['if (open(await request(m.get(key))))', 'if (false)']]],
  ["rows of nobody's are not moved", STORE, [['    const owner = provenOwner(d)\n', '    if (bucket === UNCLAIMED) return\n    const owner = provenOwner(d)\n']]],
  ["the list's order is lost", STORE, [['key: rowKey(d), seq: i, json', 'key: rowKey(d), seq: -i, json'], ['key: rowKey(d), seq: seq++', 'key: rowKey(d), seq: -seq++']]],
  ['the mark of a secret only said by another door is lost', STORE, [['secret, ...(said?.[owner]?.[doorId] ? { onlySaid: true as const } : {})', 'secret']]],
  ['marks come off before the session is decided', STORE, [["    if (expired) { d.close(); return 'local' }\n    const view", "    await confirm(d, added).catch(() => undefined)\n    if (expired) { d.close(); return 'local' }\n    const view"]]],
  ['a write the database refused is called saved', STORE, [['  putBack(batch)\n  const trouble', '  if (err) return SAVED\n  const trouble']]],
  ['other tabs are not told', STORE, [['try { channel?.postMessage', 'try { if (false) channel?.postMessage']]],
  ['what was taken off is forgotten', DB, [['tx.objectStore(TOMBSTONES).put({ ...c.del, at: Date.now() })', 'void 0']]],
]

process.env.ORDERS ??= '1500'

async function passes(file, changes) {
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
  const vitest = await startVitest('test', ['src/store/__tests__/hiddenOrders.test.ts'], { watch: false, maxWorkers: 1, reporters: [{}], silent: true }, { plugins: [broken] })
  const modules = vitest.state.getTestModules()
  const ok = modules.length === 1 && modules[0].ok()
  await vitest.close()
  process.exitCode = 0
  return { ok, missing: missing.size > 0 }
}

let bad = 0
const say = (good, name, what) => { if (!good) bad++; console.log(`${good ? 'ok ' : 'BAD'}  ${name}: ${what}`) }
const whole = await passes(null, [])
say(whole.ok, 'the code as it is', whole.ok ? 'passes' : 'fails')
for (const [name, file, changes] of FAULTS) {
  const { ok, missing } = await passes(file, changes)
  say(!ok && !missing, name, missing ? 'its line is not in the code any more' : ok ? 'NOT NOTICED' : 'noticed')
}
process.exit(bad ? 1 : 0)
