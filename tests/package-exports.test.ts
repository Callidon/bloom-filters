import {expect, test, describe} from '@jest/globals'
import {execFileSync} from 'child_process'
import path from 'path'
import fs from 'fs'

const root = path.resolve(__dirname, '..')
const packageJson = JSON.parse(
  fs.readFileSync(path.join(root, 'package.json'), 'utf8')
) as {
  name: string
  main: string
  exports: Record<string, Record<string, {types?: string; default?: string}>>
}

function getModuleName(key: string) {
  return key.replace('.', packageJson.name)
}

/**
 * Run a script with Node.js itself, from the root of the package.
 * Jest transforms the files it loads, so only a real Node.js process tells if
 * the published files can be loaded by `import` and `require`.
 * The package is loaded by its name, so it goes through the "exports" field.
 */
function runWithNode(type: 'module' | 'commonjs', script: string): string {
  return execFileSync(
    process.execPath,
    [`--input-type=${type}`, '--eval', script],
    {cwd: root, encoding: 'utf8'}
  ).trim()
}

describe('package.json should exports correctly things', () => {
  test('should have a "main" field pointing to an existing file', () => {
    expect(fs.existsSync(path.join(root, packageJson.main))).toBe(true)
  })

  test.each(['cjs', 'esm'])(
    'should tell the module system used by dist/%s',
    folder => {
      const file = path.join(root, 'dist', folder, 'package.json')
      const content = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        type: string
      }
      expect(content.type).toBe(folder === 'esm' ? 'module' : 'commonjs')
    }
  )

  Object.keys(packageJson.exports).forEach(key => {
    const value = packageJson.exports[key]
    const moduleName = getModuleName(key)

    test.each(['import', 'require'])(
      `should correctly define types and default for '${key}' with %s`,
      condition => {
        const target = value[condition]
        expect(target).toBeDefined()
        // "types" must come first to be picked by TypeScript
        expect(Object.keys(target)).toEqual(['types', 'default'])
        expect(target.types!.endsWith('.d.ts')).toBe(true)
        expect(fs.existsSync(path.join(root, target.types!))).toBe(true)
        expect(fs.existsSync(path.join(root, target.default!))).toBe(true)
      }
    )

    test(`#require('${moduleName}') should work with Node.js`, () => {
      const output = runWithNode(
        'commonjs',
        `const m = require(${JSON.stringify(moduleName)});
        console.log(Object.keys(m).length)`
      )
      expect(Number(output)).toBeGreaterThanOrEqual(0)
    })

    test(`#import '${moduleName}' should work with Node.js`, () => {
      const output = runWithNode(
        'module',
        `const m = await import(${JSON.stringify(moduleName)});
        console.log(Object.keys(m).length)`
      )
      expect(Number(output)).toBeGreaterThanOrEqual(0)
    })
  })

  test('should give the same named exports with import and require', () => {
    const name = JSON.stringify(packageJson.name)
    const required = runWithNode(
      'commonjs',
      `console.log(Object.keys(require(${name})).sort().join(','))`
    )
    const imported = runWithNode(
      'module',
      `import * as m from ${name};
      console.log(Object.keys(m).filter(k => k !== 'default').sort().join(','))`
    )
    expect(imported.split(',')).toContain('BloomFilter')
    expect(imported).toEqual(required)
  })

  test('should build a working filter with named imports', () => {
    const output = runWithNode(
      'module',
      `import {BloomFilter, HyperLogLog} from ${JSON.stringify(packageJson.name)};
      const filter = BloomFilter.from(['alice', 'bob'], 0.01);
      const sketch = new HyperLogLog(16);
      sketch.update('alice');
      console.log(filter.has('alice'), filter.has('carol'), sketch.count(true))`
    )
    expect(output).toEqual('true false 1')
  })
})
