import { existsSync } from 'fs'
import { cp, mkdir, readdir, rm, writeFile } from 'fs/promises'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { join, resolve } from 'path'

const execFileAsync = promisify(execFile)

const FFMPEG_ZIP_URL =
  'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
const OUT_DIR = resolve(process.cwd(), 'build', 'ffmpeg')
const OUT_EXE = join(OUT_DIR, 'ffmpeg.exe')
const TMP_DIR = resolve(process.cwd(), 'build', '.ffmpeg-tmp')
const TMP_ZIP = join(TMP_DIR, 'ffmpeg-release-essentials.zip')

async function findFileRecursive(dir, targetName) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      const found = await findFileRecursive(full, targetName)
      if (found) return found
    } else if (entry.name.toLowerCase() === targetName.toLowerCase()) {
      return full
    }
  }
  return null
}

async function main() {
  const force = process.argv.includes('--force')
  if (!force && existsSync(OUT_EXE)) {
    console.log(`[prepare:ffmpeg] Bundled FFmpeg already exists at ${OUT_EXE}`)
    return
  }

  await mkdir(OUT_DIR, { recursive: true })
  await rm(TMP_DIR, { recursive: true, force: true })
  await mkdir(TMP_DIR, { recursive: true })

  console.log(`[prepare:ffmpeg] Downloading official latest Windows FFmpeg from ${FFMPEG_ZIP_URL} ...`)
  const res = await fetch(FFMPEG_ZIP_URL, { redirect: 'follow' })
  if (!res.ok) {
    throw new Error(`Failed to download FFmpeg: HTTP ${res.status} ${res.statusText}`)
  }

  const buffer = Buffer.from(await res.arrayBuffer())
  await writeFile(TMP_ZIP, buffer)
  console.log(`[prepare:ffmpeg] Downloaded ${(buffer.length / 1024 / 1024).toFixed(1)} MB, extracting...`)

  const extractDir = join(TMP_DIR, 'extracted')
  await execFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Expand-Archive -LiteralPath '${TMP_ZIP.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`
    ],
    { windowsHide: true }
  )

  const foundExe = await findFileRecursive(extractDir, 'ffmpeg.exe')
  if (!foundExe) {
    throw new Error('ffmpeg.exe not found inside downloaded archive')
  }

  await cp(foundExe, OUT_EXE)
  await rm(TMP_DIR, { recursive: true, force: true })
  console.log(`[prepare:ffmpeg] Ready: ${OUT_EXE}`)
}

main().catch((err) => {
  console.error('[prepare:ffmpeg] Error:', err)
  process.exit(1)
})
