import { describe, expect, it } from 'vitest'
import {
  buildRecordArgs,
  buildRemuxArgs,
  parseFfmpegDurationSeconds,
  resolveFfmpegBinary,
  sanitizeFileName
} from '../src/main/ffmpeg'

describe('ffmpeg helpers', () => {
  it('sanitizes Windows invalid characters', () => {
    expect(sanitizeFileName('主播:A/B*C?')).toBe('主播_A_B_C_')
    expect(sanitizeFileName('   ')).toBe('unknown')
  })

  it('parses duration from ffmpeg stderr stats', () => {
    expect(parseFfmpegDurationSeconds('frame= 120 fps=30 time=01:02:03.45 bitrate=2000kbits/s')).toBe(
      3723
    )
    expect(parseFfmpegDurationSeconds('no timestamp here')).toBeNull()
  })

  it('builds TS record args with lang.live referer and optional proxy', () => {
    const args = buildRecordArgs({
      streamUrl: 'https://cdn.lang.live/live.m3u8',
      outputPath: 'C:\\videos\\test.ts',
      format: 'TS',
      segmentEnabled: false,
      segmentSeconds: 1800,
      proxyUrl: 'http://127.0.0.1:7890'
    })

    expect(args).toContain('referer: https://www.lang.live\r\n')
    expect(args).toContain('-http_proxy')
    expect(args).toContain('http://127.0.0.1:7890')
    expect(args).toContain('-f')
    expect(args).toContain('mpegts')
    expect(args[args.length - 1]).toBe('C:\\videos\\test.ts')
  })

  it('builds segmented args when segmentEnabled is true', () => {
    const args = buildRecordArgs({
      streamUrl: 'https://cdn.lang.live/live.m3u8',
      outputPath: 'C:\\videos\\%Y%m%d_%H%M%S.ts',
      format: 'TS',
      segmentEnabled: true,
      segmentSeconds: 1800
    })

    expect(args).toContain('segment')
    expect(args).toContain('-segment_time')
    expect(args).toContain('1800')
    expect(args).toContain('-strftime')
  })

  it('builds lossless TS to MP4 remux args', () => {
    const args = buildRemuxArgs('a.ts', 'a.mp4')
    expect(args).toEqual([
      '-y',
      '-loglevel',
      'error',
      '-i',
      'a.ts',
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      'a.mp4'
    ])
  })

  it('respects explicit custom ffmpeg path override', () => {
    expect(resolveFfmpegBinary('C:\\tools\\ffmpeg.exe')).toBe('C:\\tools\\ffmpeg.exe')
  })
})
