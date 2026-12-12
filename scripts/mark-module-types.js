// Node.js decides if a `.js` file is an ES module or a CommonJS module from the
// nearest package.json. The root one says "commonjs", so each build output gets
// its own package.json to tell which module system it uses.
const fs = require('fs')
const path = require('path')

const dist = path.resolve(__dirname, '..', 'dist')
const types = {cjs: 'commonjs', esm: 'module'}

for (const [folder, type] of Object.entries(types)) {
  fs.writeFileSync(
    path.join(dist, folder, 'package.json'),
    JSON.stringify({type}, null, 2) + '\n'
  )
}
