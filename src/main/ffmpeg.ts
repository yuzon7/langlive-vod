import { spawn, type ChildProcess } from 'child_process'
import { mkdir, stat, unlink } from 'fs/promises'
import { existsSync } from 'fs'
import { join } from 'path'
import type { VideoFormat } from '../shared/types'

export function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || 'unknown'
}

export function formatTimestampForFile(date: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

export function formatExtension(format: VideoFormat): string {
  return format.toLowerCase()
}

export function parseFfmpegDurationSeconds(stderrChunk: string): number | null {
  const match = /time=(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?/.exec(stderrChunk)
  if (!match) {
    return null
  }
  const hours = Number(match[1])
  const minutes = Number(match[2])
  const seconds = Number(match[3])
  if (Number.isNaN(hours) || Number.isNaN(minutes) || Number.isNaN(seconds)) {
    return null
  }
  return hours * 3600 + minutes * 60 + seconds
}

export interface BuildRecordArgsInput {
  streamUrl: string
  outputPath: string
  format: VideoFormat
  segmentEnabled: boolean
  segmentSeconds: number
  proxyUrl?: string
}

export function buildRecordArgs(input: BuildRecordArgsInput): string[] {
  const args: string[] = [
    '-y',
    '-loglevel',
    'warning',
    '-stats',
    '-headers',
    'referer: https://www.lang.live\r\n',
    '-user_agent',
    'ios/7.830 (ios 17.0; ; iPhone 15 (A2846/A3089/A3090/A3092))',
    '-reconnect',
    '1',
    '-reconnect_streamed',
    '1',
    '-reconnect_delay_max',
    '5',
    '-rw_timeout',
    '15000000'
  ]

  if (input.proxyUrl && input.proxyUrl.trim()) {
    args.push('-http_proxy', input.proxyUrl.trim())
  }

  args.push('-i', input.streamUrl)

  const isAudioOnly = input.format === 'MP3' || input.format === 'M4A'
  if (isAudioOnly) {
    args.push('-vn')
    if (input.format === 'MP3') {
      args.push('-c:a', 'libmp3lame', '-q:a', '2')
    } else {
      args.push('-c:a', 'copy')
    }
  } else {
    args.push('-c:v', 'copy', '-c:a', 'copy')
  }

  if (input.segmentEnabled && input.segmentSeconds >= 60) {
    const segmentFormatMap: Record<VideoFormat, string> = {
      TS: 'mpegts',
      MP4: 'mp4',
      FLV: 'flv',
      MKV: 'matroska',
      MP3: 'mp3',
      M4A: 'ipod'
    }
    args.push(
      '-f',
      'segment',
      '-segment_time',
      String(input.segmentSeconds),
      '-segment_format',
      segmentFormatMap[input.format],
      '-reset_timestamps',
      '1',
      '-strftime',
      '1',
      input.outputPath
    )
    return args
  }

  if (input.format === 'TS') {
    args.push('-f', 'mpegts')
  } else if (input.format === 'MP4') {
    args.push('-movflags', '+faststart')
  } else if (input.format === 'FLV') {
    args.push('-f', 'flv')
  } else if (input.format === 'MKV') {
    args.push('-f', 'matroska')
  }

  args.push(input.outputPath)
  return args
}

export function buildRemuxArgs(inputTsPath: string, outputMp4Path: string): string[] {
  return ['-y', '-loglevel', 'error', '-i', inputTsPath, '-c', 'copy', '-movflags', '+faststart', outputMp4Path]
}

export interface FfmpegCheckResult {
  available: boolean
  version?: string
  error?: string
}

export function resolveFfmpegBinary(configuredPath: string): string {
  const trimmed = configuredPath.trim()
  if (trimmed && trimmed.toLowerCase() !== 'ffmpeg' && trimmed.toLowerCase() !== 'auto') {
    return trimmed
  }

  const exeName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  const candidates = [
    process.resourcesPath ? join(process.resourcesPath, 'ffmpeg', exeName) : '',
    join(process.cwd(), 'build', 'ffmpeg', exeName)
  ].filter(Boolean)

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate
    }
  }

  return 'ffmpeg'
}

export function checkFfmpeg(ffmpegPath: string): Promise<FfmpegCheckResult> {
  const bin = resolveFfmpegBinary(ffmpegPath)
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    const child = spawn(bin, ['-version'], { windowsHide: true })

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', (err) => {
      resolve({
        available: false,
        error: `找不到 FFmpeg（${bin}）：${err.message}`
      })
    })
    child.on('close', (code) => {
      if (code === 0) {
        const firstLine = stdout.split(/\r?\n/)[0]?.trim() || 'ffmpeg available'
        resolve({ available: true, version: firstLine })
      } else {
        resolve({
          available: false,
          error: stderr.trim() || `FFmpeg 檢測失敗（退出碼 ${code ?? -1}）`
        })
      }
    })
  })
}

export function remuxTsToMp4(
  ffmpegPath: string,
  inputTsPath: string,
  deleteSource: boolean
): Promise<string> {
  const bin = resolveFfmpegBinary(ffmpegPath)
  const outputMp4Path = inputTsPath.replace(/\.ts$/i, '.mp4')
  const args = buildRemuxArgs(inputTsPath, outputMp4Path)

  return new Promise((resolve, reject) => {
    let stderr = ''
    const child = spawn(bin, args, { windowsHide: true })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', (err) => reject(err))
    child.on('close', async (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `TS 轉 MP4 失敗（退出碼 ${code ?? -1}）`))
        return
      }
      if (deleteSource && existsSync(inputTsPath)) {
        await unlink(inputTsPath).catch(() => undefined)
      }
      resolve(outputMp4Path)
    })
  })
}

export interface RecordingHandle {
  outputFolder: string
  outputPath: string
  isSegmented: boolean
  stop: () => Promise<void>
}

export interface StartRecordingOptions {
  ffmpegPath: string
  streamUrl: string
  outputDir: string
  outputFolder?: string
  anchorName: string
  roomId: string
  format: VideoFormat
  segmentEnabled: boolean
  segmentSeconds: number
  proxyUrl?: string
  onProgress: (durationSec: number, fileSizeBytes: number) => void
  onStderr: (line: string) => void
  onExit: (code: number | null, signal: NodeJS.Signals | null, stoppedManually: boolean) => void
}

export async function startFfmpegRecording(
  options: StartRecordingOptions
): Promise<RecordingHandle> {
  const safeAnchor = sanitizeFileName(options.anchorName)
  const outputFolder =
    options.outputFolder?.trim() || join(options.outputDir, `${safeAnchor}_${options.roomId}`)
  await mkdir(outputFolder, { recursive: true })

  const ext = formatExtension(options.format)
  const isSegmented = options.segmentEnabled && options.segmentSeconds >= 60
  const fileName = isSegmented
    ? `%Y%m%d_%H%M%S_${safeAnchor}.${ext}`
    : `${formatTimestampForFile()}_${safeAnchor}.${ext}`
  const outputPath = join(outputFolder, fileName)

  const bin = resolveFfmpegBinary(options.ffmpegPath)
  const args = buildRecordArgs({
    streamUrl: options.streamUrl,
    outputPath,
    format: options.format,
    segmentEnabled: isSegmented,
    segmentSeconds: options.segmentSeconds,
    proxyUrl: options.proxyUrl
  })

  const child: ChildProcess = spawn(bin, args, { windowsHide: true })
  let stoppedManually = false
  let lastDurationSec = 0
  let lastStatAt = 0

  child.stderr?.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8')
    const duration = parseFfmpegDurationSeconds(text)
    if (duration !== null) {
      lastDurationSec = duration
      const now = Date.now()
      if (now - lastStatAt >= 1500) {
        lastStatAt = now
        if (!isSegmented) {
          stat(outputPath)
            .then((s) => options.onProgress(lastDurationSec, s.size))
            .catch(() => options.onProgress(lastDurationSec, 0))
        } else {
          options.onProgress(lastDurationSec, 0)
        }
      }
      return
    }

    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('frame=') && !line.startsWith('size='))
    for (const line of lines) {
      options.onStderr(line)
    }
  })

  const exitPromise = new Promise<void>((resolve) => {
    child.on('close', (code, signal) => {
      options.onExit(code, signal, stoppedManually)
      resolve()
    })
    child.on('error', (err) => {
      options.onStderr(`FFmpeg 啟動錯誤：${err.message}`)
      options.onExit(-1, null, stoppedManually)
      resolve()
    })
  })

  const stop = async (): Promise<void> => {
    if (child.exitCode !== null || child.killed) {
      return
    }
    stoppedManually = true
    try {
      child.stdin?.write('q\n')
    } catch {
      // ignore broken pipe
    }
    const forceTimer = setTimeout(() => {
      if (child.exitCode === null && !child.killed) {
        child.kill('SIGTERM')
      }
    }, 6_000)

    await exitPromise
    clearTimeout(forceTimer)
  }

  return {
    outputFolder,
    outputPath,
    isSegmented,
    stop
  }
}
