import { createHash } from 'crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'fs'
import { join, resolve } from 'path'

const ROOT = resolve(process.cwd())
const RELEASE_EXE = join(ROOT, 'src-tauri', 'target', 'release', 'langlive-vod.exe')
const FFMPEG_EXE = join(ROOT, 'build', 'ffmpeg', 'ffmpeg.exe')
const PORTABLE_DIR = join(ROOT, 'dist', 'LangLiveVOD-v2.0.0-Rust-Portable')
const TARGET_EXE = join(PORTABLE_DIR, '落日錄播.exe')
const TARGET_FFMPEG_DIR = join(PORTABLE_DIR, 'ffmpeg')
const TARGET_FFMPEG = join(TARGET_FFMPEG_DIR, 'ffmpeg.exe')

function sha256File(filePath) {
  const hash = createHash('sha256')
  hash.update(readFileSync(filePath))
  return hash.digest('hex').toUpperCase()
}

if (!existsSync(RELEASE_EXE)) {
  console.error(`[package-portable] 找不到 Rust 編譯產物：${RELEASE_EXE}`)
  process.exit(1)
}

mkdirSync(TARGET_FFMPEG_DIR, { recursive: true })
copyFileSync(RELEASE_EXE, TARGET_EXE)

if (existsSync(FFMPEG_EXE)) {
  copyFileSync(FFMPEG_EXE, TARGET_FFMPEG)
} else {
  console.warn(`[package-portable] 警告：未找到內建 FFmpeg（${FFMPEG_EXE}），請先執行 npm run prepare:ffmpeg`)
}

const exeSizeMb = (statSync(TARGET_EXE).size / (1024 * 1024)).toFixed(2)
const sha = sha256File(TARGET_EXE)

console.log(`[package-portable] ✅ 免安裝套件已產出：${PORTABLE_DIR}`)
console.log(`[package-portable]    主程式：${TARGET_EXE} (${exeSizeMb} MB)`)
console.log(`[package-portable]    SHA-256：${sha}`)
if (existsSync(TARGET_FFMPEG)) {
  const ffSizeMb = (statSync(TARGET_FFMPEG).size / (1024 * 1024)).toFixed(2)
  console.log(`[package-portable]    內建 FFmpeg：${TARGET_FFMPEG} (${ffSizeMb} MB)`)
}
