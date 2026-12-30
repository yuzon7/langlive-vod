import { readdirSync } from 'fs'
import { join } from 'path'

export function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    return entry.isDirectory() ? listFiles(full) : [full]
  })
}

/** 找出 buffer 內出現的本機路徑；同時比對兩種斜線與 UTF-8／UTF-16LE。 */
export function findPrivatePaths(buffer, privatePaths) {
  return privatePaths.filter((path) => {
    const variants = new Set([path, path.replaceAll('\\', '/'), path.replaceAll('\\', '\\\\')])
    return [...variants].some(
      (v) => buffer.includes(Buffer.from(v, 'utf8')) || buffer.includes(Buffer.from(v, 'utf16le'))
    )
  })
}
