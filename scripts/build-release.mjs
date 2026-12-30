// 編譯 release 版，並把 exe 內的本機路徑（含使用者名稱）換成中性名稱。
import { spawnSync } from 'child_process'
import { homedir } from 'os'
import { join, resolve } from 'path'

const ROOT = resolve(process.cwd())
const CARGO_HOME = resolve(process.env.CARGO_HOME || join(homedir(), '.cargo'))

// rustc 以最後符合的規則為準，因此由廣到窄排列。
const remaps = [
  [homedir(), 'home'],
  [CARGO_HOME, 'cargo'],
  [ROOT, 'langlive-vod']
]
// 使用 ENCODED 版本（以 \x1f 分隔），路徑含空白時才不會被拆開。
const flags = remaps.map(([from, to]) => `--remap-path-prefix=${from}=${to}`)

const cli = join(ROOT, 'node_modules', '@tauri-apps', 'cli', 'tauri.js')
const result = spawnSync(process.execPath, [cli, 'build', '--no-bundle', '--features', 'embed-ffmpeg'], {
  stdio: 'inherit',
  env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') }
})
if (result.error) {
  console.error('[build-release] 無法啟動 Tauri CLI：', result.error)
}
process.exit(result.status ?? 1)
