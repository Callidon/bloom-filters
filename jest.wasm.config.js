// Run the tests with the hash function used in a Web browser (`xxhash-wasm`),
// instead of the native addon of Node.js.
// `#xxhash` is resolved with the "browser" condition, on the ES module build:
// it needs the ES module support of Jest, see the "test:wasm" script.
module.exports = {
  testEnvironment: 'node',
  testEnvironmentOptions: {
    customExportConditions: ['browser', 'node', 'node-addons'],
  },
  extensionsToTreatAsEsm: ['.ts'],
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {useESM: true, tsconfig: './tsconfig.jest.wasm.json'},
    ],
  },
  // these tests start Node.js processes to check the package itself, with
  // `require`: they do not depend on the hash function of the test run
  testPathIgnorePatterns: [
    '/node_modules/',
    '/tests/package-exports.test.ts',
    '/tests/xxhash.test.ts',
  ],
}
