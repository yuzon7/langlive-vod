import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { findPrivatePaths } from '../scripts/release-privacy-check.mjs'

const HOME = 'C:\\Users\\demo'

describe('release privacy check', () => {
  it('finds private paths in either slash style and encoding', () => {
    assert.deepEqual(findPrivatePaths(Buffer.from('x C:\\Users\\demo\\.cargo'), [HOME]), [HOME])
    assert.deepEqual(findPrivatePaths(Buffer.from('x C:/Users/demo/.cargo'), [HOME]), [HOME])
    assert.deepEqual(findPrivatePaths(Buffer.from(`x ${HOME}`, 'utf16le'), [HOME]), [HOME])
    assert.deepEqual(findPrivatePaths(Buffer.from('cargo\\registry\\src'), [HOME]), [])
  })
})
