import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { checkReleaseDir, findPrivatePaths } from '../scripts/release-privacy-check.mjs'

const HOME = 'C:\\Users\\demo'

describe('release privacy check', () => {
  it('finds private paths in either slash style and encoding', () => {
    assert.deepEqual(findPrivatePaths(Buffer.from('x C:\\Users\\demo\\.cargo'), [HOME]), [HOME])
    assert.deepEqual(findPrivatePaths(Buffer.from('x C:/Users/demo/.cargo'), [HOME]), [HOME])
    assert.deepEqual(findPrivatePaths(Buffer.from(`x ${HOME}`, 'utf16le'), [HOME]), [HOME])
    assert.deepEqual(findPrivatePaths(Buffer.from('cargo\\registry\\src'), [HOME]), [])
  })

  it('reports leaked paths plus unexpected and missing files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-check-'))
    try {
      mkdirSync(join(dir, 'sub'))
      writeFileSync(join(dir, 'app.exe'), `built in ${HOME}`)
      writeFileSync(join(dir, 'sub', 'rooms.json'), '[]')
      assert.equal(checkReleaseDir(dir, ['app.exe', 'LICENSE.txt'], [HOME]).length, 3)
      assert.deepEqual(checkReleaseDir(dir, ['app.exe', 'sub/rooms.json'], []), [])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
