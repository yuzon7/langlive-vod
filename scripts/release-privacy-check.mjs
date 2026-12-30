import { readdirSync, readFileSync } from 'fs'
import { join, relative } from 'path'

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

/** 確認發布資料夾只含預期檔案，且沒有任何檔案帶有本機路徑。回傳問題清單。 */
export function checkReleaseDir(dir, expectedFiles, privatePaths) {
  const files = listFiles(dir).map((f) => relative(dir, f).replaceAll('\\', '/'))
  const problems = []
  for (const file of files) {
    if (!expectedFiles.includes(file)) problems.push(`多出未預期的檔案：${file}`)
    for (const hit of findPrivatePaths(readFileSync(join(dir, file)), privatePaths)) {
      problems.push(`${file} 含有本機路徑：${hit}`)
    }
  }
  for (const file of expectedFiles) {
    if (!files.includes(file)) problems.push(`缺少檔案：${file}`)
  }
  return problems
}
