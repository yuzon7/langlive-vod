import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { basename, join, resolve } from 'path'
import { findPrivatePaths, listFiles } from './release-privacy-check.mjs'

const ROOT = resolve(process.cwd())
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const BUILT_EXE = join(ROOT, 'src-tauri', 'target', 'release', 'langlive-vod.exe')
const FFMPEG_EXE = join(ROOT, 'build', 'ffmpeg', 'ffmpeg.exe')
const RELEASE_DIR = join(ROOT, 'dist', 'release')
const RELEASE_EXE = join(RELEASE_DIR, `LangLive-VOD-${version}-x64-portable.exe`)

function fail(message) {
  console.error(`[package-portable] ${message}`)
  process.exit(1)
}

const sha256 = (file) =>
  createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase()

for (const required of [BUILT_EXE, FFMPEG_EXE]) {
  if (!existsSync(required)) fail(`找不到 ${required}，請執行 npm run build:win`)
}

// 從成品實際解出內嵌的 FFmpeg，確認與來源一致，並一併檢查個人路徑。
const problems = []
const tmp = mkdtempSync(join(tmpdir(), 'langlive-release-'))
try {
  execFileSync(BUILT_EXE, ['--extract-ffmpeg', tmp], { windowsHide: true })
  const extracted = listFiles(tmp)
  const ffmpeg = extracted.find((f) => basename(f) === 'ffmpeg.exe')
  if (!ffmpeg || sha256(ffmpeg) !== sha256(FFMPEG_EXE)) {
    problems.push('內嵌的 FFmpeg 與 build/ffmpeg/ffmpeg.exe 不一致')
  }
  for (const file of [BUILT_EXE, ...extracted]) {
    for (const hit of findPrivatePaths(readFileSync(file), [homedir(), ROOT])) {
      problems.push(`${basename(file)} 含有本機路徑：${hit}`)
    }
  }
} catch (err) {
  problems.push(`無法從成品解出 FFmpeg：${err.message}`)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
if (problems.length > 0) fail(`成品檢查未通過，已停止打包：\n  ${problems.join('\n  ')}`)

mkdirSync(RELEASE_DIR, { recursive: true })
copyFileSync(BUILT_EXE, RELEASE_EXE)

console.log('[package-portable] 成品檢查通過：內嵌 FFmpeg 一致，未發現本機路徑')
console.log(`[package-portable] 發布檔：${RELEASE_EXE}`)
console.log(`[package-portable] 大小：${(statSync(RELEASE_EXE).size / 1024 / 1024).toFixed(2)} MB`)
console.log(`[package-portable] SHA-256：${sha256(RELEASE_EXE)}`)
