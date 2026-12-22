// The repo's own vitest settings, with the files shared out by how long each takes rather than by the hash of its name:
// by name, the slowest shard took 220 s while the quickest took 126 s. Used by shard.mjs only.
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { BaseSequencer, type TestSpecification } from 'vitest/node'
import base from '../../vite.config'
import { share, weigher } from './share.mjs'

const weigh = weigher(JSON.parse(readFileSync('.github/suite/times.json', 'utf8')))
const nameOf = (s: TestSpecification): string => relative(process.cwd(), s.moduleId)

class ByTime extends BaseSequencer {
  async shard(specs: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!
    const mine = new Set(share(specs.map(nameOf), weigh, count)[index - 1])
    return specs.filter((s) => mine.has(nameOf(s)))
  }
  /** The longest first, so none is left to run alone at the end. */
  async sort(specs: TestSpecification[]): Promise<TestSpecification[]> {
    return [...specs].sort((a, b) => weigh(nameOf(b)) - weigh(nameOf(a)))
  }
}

export default async () => {
  const c = await (base as () => Promise<{ test?: object }>)()
  return { ...c, test: { ...c.test, sequence: { sequencer: ByTime } } }
}
