import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { join, resolve } from 'path'
import { checkReleaseDir } from './release-privacy-check.mjs'

const ROOT = resolve(process.cwd())
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const RELEASE_EXE = join(ROOT, 'src-tauri', 'target', 'release', 'langlive-vod.exe')
const FFMPEG_EXE = join(ROOT, 'build', 'ffmpeg', 'ffmpeg.exe')
const NAME = `LangLiveVOD-v${version}-win-x64-portable`
const RELEASE_DIR = join(ROOT, 'dist', 'release')
const PORTABLE_DIR = join(RELEASE_DIR, NAME)
const ZIP_PATH = join(RELEASE_DIR, `${NAME}.zip`)
const EXPECTED_FILES = ['落日錄播.exe', 'LICENSE.txt', 'ffmpeg/ffmpeg.exe', 'ffmpeg/FFMPEG-LICENSE.txt']

function fail(message) {
  console.error(`[package-portable] ${message}`)
  process.exit(1)
}

for (const required of [RELEASE_EXE, FFMPEG_EXE]) {
  if (!existsSync(required)) fail(`找不到 ${required}，請執行 npm run build:win`)
}

const ffmpegVersion = execFileSync(FFMPEG_EXE, ['-version'], { encoding: 'utf8' }).split(/\r?\n/)[0]
const ffmpegLicense = execFileSync(FFMPEG_EXE, ['-hide_banner', '-L'], { encoding: 'utf8' })

rmSync(PORTABLE_DIR, { recursive: true, force: true })
rmSync(ZIP_PATH, { force: true })
mkdirSync(join(PORTABLE_DIR, 'ffmpeg'), { recursive: true })
copyFileSync(RELEASE_EXE, join(PORTABLE_DIR, '落日錄播.exe'))
copyFileSync(FFMPEG_EXE, join(PORTABLE_DIR, 'ffmpeg', 'ffmpeg.exe'))
copyFileSync(join(ROOT, 'LICENSE'), join(PORTABLE_DIR, 'LICENSE.txt'))
writeFileSync(
  join(PORTABLE_DIR, 'ffmpeg', 'FFMPEG-LICENSE.txt'),
  [
    'FFmpeg 是獨立程式，不屬於 LangLive VOD 的 MIT 授權範圍。',
    ffmpegVersion,
    '執行檔來源：https://www.gyan.dev/ffmpeg/builds/',
    'FFmpeg 原始碼：https://ffmpeg.org/download.html',
    '授權全文：https://www.gnu.org/licenses/gpl-3.0.html',
    '',
    ffmpegLicense
  ].join('\r\n')
)

const problems = checkReleaseDir(PORTABLE_DIR, EXPECTED_FILES, [homedir(), ROOT])
if (problems.length > 0) {
  rmSync(PORTABLE_DIR, { recursive: true, force: true })
  fail(`隱私檢查未通過，已停止打包：\n  ${problems.join('\n  ')}`)
}

const quote = (s) => `'${s.replaceAll("'", "''")}'`
execFileSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    `$ErrorActionPreference='Stop'; Compress-Archive -LiteralPath ${quote(PORTABLE_DIR)} -DestinationPath ${quote(ZIP_PATH)}`
  ],
  { stdio: 'inherit', windowsHide: true }
)

const sha = createHash('sha256').update(readFileSync(ZIP_PATH)).digest('hex').toUpperCase()
console.log(`[package-portable] 隱私檢查通過：${EXPECTED_FILES.length} 個檔案`)
console.log(`[package-portable] 發布檔：${ZIP_PATH}`)
console.log(`[package-portable] 大小：${(statSync(ZIP_PATH).size / 1024 / 1024).toFixed(2)} MB`)
console.log(`[package-portable] SHA-256：${sha}`)
