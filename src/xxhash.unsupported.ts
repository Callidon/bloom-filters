/**
 * Used in place of `xxhash.ts` when a bundler targets a Web browser and loads
 * the CommonJS build (see scripts/mark-module-types.js).
 * In a browser the hash function is a WebAssembly module, started with a
 * top-level await, which CommonJS does not have. So it fails here, with an
 * explanation, as soon as the library is loaded.
 */
const message =
  'bloom-filters: in a Web browser, the library must be loaded with `import`, not with `require`. ' +
  "Use `import {BloomFilter} from 'bloom-filters'`, or set your bundler to use ES modules."

// never called, it only gives this file the same export as `xxhash.ts`
export function xxh64(): bigint {
  throw new Error(message)
}

throw new Error(message)
