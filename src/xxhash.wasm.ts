import xxhash from 'xxhash-wasm'
import {HashableInput} from './types.js'

/**
 * XXH64 for Web browsers, with the WebAssembly build of `xxhash-wasm`.
 * It gives the same hashes as `xxhash.ts`, so a filter built with Node.js can
 * be used in a browser, and the other way around.
 *
 * The WebAssembly module is started when this file is imported, with a
 * top-level await. So this file only exists in the ES module build: a Web
 * browser bundle must load the library with `import`, not with `require`.
 */
const {h64, h64Raw} = await xxhash()

/**
 * Hash an element with the 64-bits version of XXH64
 * @param input - The element to hash, strings are hashed as UTF-8
 * @param seed - The seed of the hash function
 * @return The hash, as an unsigned 64-bits integer
 */
export function xxh64(input: HashableInput, seed = 0n): bigint {
  seed = BigInt.asUintN(64, seed)
  return typeof input === 'string' ? h64(input, seed) : h64Raw(input, seed)
}
