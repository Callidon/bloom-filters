import {xxh64 as nativeXxh64} from '@node-rs/xxhash'
import {HashableInput} from './types.js'

/**
 * Hash an element with the 64-bits version of XXH64.
 * This is the Node.js version: it uses the native addon of `@node-rs/xxhash`.
 * Bundlers targeting a Web browser use `xxhash.wasm.ts` instead, which gives
 * the same hashes without the native addon (see scripts/mark-module-types.js).
 * @param input - The element to hash, strings are hashed as UTF-8
 * @param seed - The seed of the hash function
 * @return The hash, as an unsigned 64-bits integer
 */
export function xxh64(input: HashableInput, seed = 0n): bigint {
  return nativeXxh64(input, BigInt.asUintN(64, seed))
}
