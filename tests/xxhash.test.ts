import {expect, test, describe} from '@jest/globals'
import {xxh64 as native} from '../dist/esm/xxhash'
import {xxh64 as reference} from '@node-rs/xxhash'
import {execFileSync} from 'child_process'
import path from 'path'

describe('xxh64', () => {
  // Values from the reference implementation of XXH64
  test.each([
    ['', 0n, 0xef46db3751d8e999n],
    ['a', 0n, 0xd24ec4f1a98c6e5bn],
    ['abc', 0n, 0x44bc2cf5ad770999n],
  ])('should hash "%s" with the seed %d', (input, seed, expected) => {
    expect(native(input, seed)).toEqual(expected)
  })

  test('should hash strings as UTF-8', () => {
    for (const input of [
      'alice',
      'héllo wörld',
      '日本語のテキスト',
      '🙂🙃'.repeat(20),
    ]) {
      for (const seed of [0n, 1n, 0x1234567890abcdefn, 2n ** 64n - 1n]) {
        expect(native(input, seed)).toEqual(reference(input, seed))
      }
    }
  })

  test('should use the seed modulo 2^64', () => {
    expect(native('alice', 2n ** 64n + 5n)).toEqual(native('alice', 5n))
    expect(native('alice', -1n)).toEqual(native('alice', 2n ** 64n - 1n))
  })

  // The WebAssembly version starts with a top-level await, which Jest cannot
  // load: it is compared to the native addon in a Node.js process.
  test('should give the same hashes with WebAssembly as with the native addon', () => {
    const script = `
      import {xxh64 as wasm} from './dist/esm/xxhash.wasm.js'
      import {xxh64 as native} from './dist/esm/xxhash.js'
      let checks = 0, mismatches = 0
      const lengths = [...Array(130).keys(), 255, 256, 257, 1000, 70000]
      for (const length of lengths) {
        for (const seed of [0n, 7n, 0x1234567890abcdefn, 2n ** 64n - 1n, 2n ** 64n + 5n, -1n]) {
          const text = 'é🙂'.repeat(length % 5) + 'k'.repeat(length)
          const bytes = new Uint8Array(length).map((_, i) => (i * 31 + length) & 255)
          for (const input of [text, bytes]) {
            checks++
            if (wasm(input, seed) !== native(input, seed)) mismatches++
          }
        }
      }
      console.log(JSON.stringify({checks, mismatches}))`
    const output = execFileSync(
      process.execPath,
      ['--input-type=module', '--eval', script],
      {cwd: path.resolve(__dirname, '..'), encoding: 'utf8'}
    )
    expect(JSON.parse(output)).toEqual({checks: 1620, mismatches: 0})
  })

  test('should explain that a browser bundle cannot use require', () => {
    // a bundler targeting a Web browser loads this file with the CommonJS build
    expect(() => require('../dist/cjs/xxhash.unsupported.js')).toThrow(
      'in a Web browser, the library must be loaded with `import`'
    )
  })
})
