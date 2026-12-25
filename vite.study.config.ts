// STUDY only: the same config with its cache in this worktree, so nothing is written into the shared node_modules.
import { mergeConfig, type UserConfig, type ConfigEnv } from 'vite'
import base from './vite.config'
export default async (env: ConfigEnv): Promise<UserConfig> => {
  const b = typeof base === 'function' ? await base(env) : await base
  return mergeConfig(b, { cacheDir: '/data/repos/onosendai-v2-wt-mossvines/.vite-study-cache' })
}
