import { existsSync } from 'fs'
import { mkdir, readFile, rm, writeFile } from 'fs/promises'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { join, resolve } from 'path'
import { pathToFileURL } from 'url'

const execFileAsync = promisify(execFile)

const SIZES = [256, 128, 64, 48, 32, 16]
const BUILD_DIR = resolve(process.cwd(), 'build')
const SVG_PATH = join(BUILD_DIR, 'icon.svg')
const OUT_ICO = join(BUILD_DIR, 'icon.ico')
const OUT_PNG = join(BUILD_DIR, 'icon.png')
const TMP_DIR = join(BUILD_DIR, '.icon-tmp')

function findBrowser() {
  const candidates = [
    join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe')
  ]
  return candidates.find((p) => existsSync(p))
}

function packIco(entries) {
  const count = entries.length
  const headerSize = 6
  const dirEntrySize = 16
  let offset = headerSize + count * dirEntrySize

  const header = Buffer.alloc(headerSize)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: 1 = ICO
  header.writeUInt16LE(count, 4)

  const dirBuffers = []
  const dataBuffers = []

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(dirEntrySize)
    dir.writeUInt8(size >= 256 ? 0 : size, 0) // width (0 means 256)
    dir.writeUInt8(size >= 256 ? 0 : size, 1) // height (0 means 256)
    dir.writeUInt8(0, 2) // color palette
    dir.writeUInt8(0, 3) // reserved
    dir.writeUInt16LE(1, 4) // color planes
    dir.writeUInt16LE(32, 6) // bits per pixel
    dir.writeUInt32LE(png.length, 8) // image size
    dir.writeUInt32LE(offset, 12) // offset
    dirBuffers.push(dir)
    dataBuffers.push(png)
    offset += png.length
  }

  return Buffer.concat([header, ...dirBuffers, ...dataBuffers])
}

async function main() {
  const browser = findBrowser()
  if (!browser) {
    throw new Error('Microsoft Edge or Google Chrome not found for SVG rasterization')
  }

  const svgContent = await readFile(SVG_PATH, 'utf8')
  await rm(TMP_DIR, { recursive: true, force: true })
  await mkdir(TMP_DIR, { recursive: true })

  const entries = []
  for (const size of SIZES) {
    const htmlPath = join(TMP_DIR, `icon-${size}.html`)
    const pngPath = join(TMP_DIR, `icon-${size}.png`)
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      html,body{margin:0;padding:0;width:${size}px;height:${size}px;background:transparent;overflow:hidden;}
      svg{display:block;width:${size}px;height:${size}px;}
    </style></head><body>${svgContent}</body></html>`
    await writeFile(htmlPath, html, 'utf8')

    await execFileAsync(
      browser,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--default-background-color=00000000',
        `--window-size=${size},${size}`,
        `--screenshot=${pngPath}`,
        pathToFileURL(htmlPath).href
      ],
      { windowsHide: true }
    )

    const png = await readFile(pngPath)
    entries.push({ size, png })
    if (size === 256) {
      await writeFile(OUT_PNG, png)
    }
  }

  const icoBuffer = packIco(entries)
  await writeFile(OUT_ICO, icoBuffer)
  await rm(TMP_DIR, { recursive: true, force: true })
  console.log(`[build-icon] Generated ${OUT_ICO} (${icoBuffer.length} bytes, ${SIZES.join('/')}px) and ${OUT_PNG}`)
}

main().catch((err) => {
  console.error('[build-icon] Error:', err)
  process.exit(1)
})
