// Each build output gets its own package.json, for two things:
// - "type": Node.js decides if a `.js` file is an ES module or a CommonJS module
//   from the nearest package.json, and the root one says "commonjs".
// - "imports": the files import their hash function with `#xxhash`. Bundlers
//   targeting a Web browser use the "browser" entry of the ES module build,
//   everything else the default one.
const fs = require('fs')
const path = require('path')

const dist = path.resolve(__dirname, '..', 'dist')
const outputs = {
  cjs: {
    type: 'commonjs',
    // the WebAssembly version needs a top-level await, which CommonJS does not
    // have: a CommonJS bundle for a Web browser fails with an explanation
    imports: {
      '#xxhash': {browser: './xxhash.unsupported.js', default: './xxhash.js'},
    },
  },
  esm: {
    type: 'module',
    imports: {'#xxhash': {browser: './xxhash.wasm.js', default: './xxhash.js'}},
  },
}

for (const [folder, content] of Object.entries(outputs)) {
  fs.writeFileSync(
    path.join(dist, folder, 'package.json'),
    JSON.stringify(content, null, 2) + '\n'
  )
}
