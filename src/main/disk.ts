import { statfs } from 'fs/promises'
import { existsSync } from 'fs'
import { dirname, parse } from 'path'

export async function getFreeDiskSpaceGb(targetDir: string): Promise<number> {
  let probePath = targetDir
  while (probePath && !existsSync(probePath)) {
    const parent = dirname(probePath)
    if (parent === probePath) {
      probePath = parse(targetDir).root || '.'
      break
    }
    probePath = parent
  }

  const stats = await statfs(probePath)
  const freeBytes = Number(stats.bavail) * Number(stats.bsize)
  return Number((freeBytes / 1024 ** 3).toFixed(2))
}

export function isDiskSpaceSufficient(freeGb: number, minDiskSpaceGb: number): boolean {
  if (minDiskSpaceGb <= 0) {
    return true
  }
  return freeGb >= minDiskSpaceGb
}
