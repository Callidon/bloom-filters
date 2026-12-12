import {expect, test, describe} from '@jest/globals'
import InvertibleBloomFilter from 'bloom-filters/iblt/invertible-bloom-lookup-tables'
import Cell from 'bloom-filters/iblt/cell'
import {exportBigInt, randomInt} from 'bloom-filters/utils'
import random from 'random'
import range from 'lodash/range'
import seedrandom from 'seedrandom'
import {getSeedTest} from './common'

describe('Invertible Bloom Lookup Tables', () => {
  const keys = 1000
  const hashCount = 3
  const alpha = 1.5
  const d = 100
  let size = Math.ceil(alpha * d)
  size = size + (hashCount - (size % hashCount))
  const seed = getSeedTest()
  random.use(seedrandom('' + seed))
  const toInsert = [
    'help',
    'meow',
    JSON.stringify({
      data: 'hello world',
    }),
  ]

  describe('#add', () => {
    test('should add element to the filter with #add', () => {
      const iblt = new InvertibleBloomFilter(d, alpha, hashCount, seed)
      expect(iblt._hashCount).toEqual(hashCount)
      expect(iblt._size).toEqual(size)
      expect(iblt.length).toEqual(0)
      expect(iblt._elements.length).toEqual(size)
      toInsert.forEach(e => {
        iblt.add(e)
      })
      expect(iblt.length).toEqual(toInsert.length)
    })
    test('adding one element should be a pure cell', () => {
      const iblt = new InvertibleBloomFilter(d, alpha, hashCount, seed)
      iblt.add('meow')
      const cell = iblt._elements.find(c => c._count !== 0)
      expect(cell).toBeDefined()
      expect(iblt.isCellPure(cell!)).toBe(true)
    })
  })

  describe('#remove', () => {
    test('should remove element from the iblt', () => {
      const iblt = new InvertibleBloomFilter(d, alpha, hashCount, seed)
      expect(iblt._hashCount).toEqual(hashCount)
      expect(iblt._size).toEqual(size)
      expect(iblt.length).toEqual(0)
      expect(iblt._elements.length).toEqual(size)
      toInsert.forEach(e => {
        iblt.add(e)
      })
      expect(iblt.length).toEqual(toInsert.length)
      toInsert.forEach(e => {
        iblt.remove(e)
      })
      expect(iblt.length).toEqual(0)
    })
  })

  describe('#has', () => {
    test('should get an element from the iblt with #has', () => {
      const iblt = new InvertibleBloomFilter(d, alpha, hashCount, seed)
      toInsert.forEach(e => {
        iblt.add(e)
      })
      toInsert.forEach(e => {
        const query = iblt.has(e)
        expect(query).toEqual(true)
      })
    })
  })

  describe('#listEntries', () => {
    test('should get all element from the filter', () => {
      const iblt = new InvertibleBloomFilter(d, alpha, hashCount, seed)
      toInsert.forEach(e => {
        iblt.add(e)
      })
      const output = iblt.listEntries()
      expect(output.length).toEqual(toInsert.length)
      expect(output.sort()).toEqual(toInsert.sort())
    })
  })

  describe('#create', () => {
    test('should create correctly an IBLT', () => {
      const iblt = new InvertibleBloomFilter(d, alpha, hashCount, seed)
      toInsert.forEach(e => {
        iblt.add(e)
      })
      const output = iblt.listEntries()
      expect(output.length).toEqual(toInsert.length)
      expect(output.sort()).toEqual(toInsert.sort())
    })
  })

  test('should export an Invertible Bloom Filter to a JSON object', () => {
    const iblt = new InvertibleBloomFilter(d, alpha, hashCount, seed)
    toInsert.forEach(e => {
      iblt.add(e)
    })
    const exported = iblt.saveAsJSON()
    expect(exported._seed).toEqual(exportBigInt(seed))
    expect(exported._size).toEqual(iblt._size)
    expect(exported._hashCount).toEqual(iblt._hashCount)
    expect(exported._alpha).toEqual(iblt._alpha)
    expect(exported._differences).toEqual(iblt._differences)
    exported._elements.forEach((item, index) => {
      expect(JSON.stringify(item)).toEqual(
        JSON.stringify(iblt._elements[index].saveAsJSON())
      )
    })
  })

  describe(`Multiple run with different seeds for d=${d}`, () => {
    range(0, 10)
      .map(r => [r, BigInt(randomInt(1, Number.MAX_SAFE_INTEGER))])
      .forEach(([r, seed]) => {
        test(`should decodes correctly elements (run ${r} with seed ${seed})`, () => {
          const iblt = new InvertibleBloomFilter(
            d,
            alpha,
            hashCount,
            seed as bigint
          )
          const setDiffplus: string[] = []
          const setDiffminus: string[] = []
          const remote = new InvertibleBloomFilter(
            d,
            alpha,
            hashCount,
            seed as bigint
          )
          for (let i = 0; i < keys; ++i) {
            const hash = i.toString()
            if (i < keys - d) {
              iblt.add(hash)
              remote.add(hash)
            } else {
              // randomly allocate the element one of plus or minus set
              const rn = iblt.random()
              if (rn < 0.5) {
                setDiffplus.push(hash)
                iblt.add(hash)
              } else {
                setDiffminus.push(hash)
                remote.add(hash)
              }
            }
          }
          expect(remote.length).toEqual(keys - setDiffplus.length)
          expect(iblt.length).toEqual(keys - setDiffminus.length)
          const diff = setDiffplus.length + setDiffminus.length
          expect(diff).toEqual(d)

          // substract
          const sub = iblt.substract(remote)
          // if no pure = no decode; we must have at least one pure cell
          expect(sub._elements.some(c => sub.isCellPure(c))).toEqual(true)

          const res = sub.decode()
          expect(res.success).toEqual(true)

          expect(JSON.stringify(res.additional.sort())).toEqual(
            JSON.stringify(setDiffplus.sort())
          )
          expect(JSON.stringify(res.missing.sort())).toEqual(
            JSON.stringify(setDiffminus.sort())
          )
        })
      })
  })

  describe('#genIndexes', () => {
    test.each([
      [100, 1.5, 3],
      [100, 2, 6],
      [10, 2, 6],
      [1, 1, 4],
    ])(
      'should give distinct indexes, one per sub-table (d=%d, alpha=%d, hashCount=%d)',
      (differences, ratio, hashes) => {
        const iblt = new InvertibleBloomFilter(differences, ratio, hashes)
        const subSize = iblt._size / hashes
        expect(Number.isInteger(subSize)).toBe(true)
        for (let i = 0; i < 1000; i++) {
          const indexes = iblt.genIndexes(`key-${i}`)
          expect(indexes).toHaveLength(hashes)
          expect(new Set(indexes).size).toEqual(hashes)
          indexes.forEach((index, n) => {
            expect(Math.floor(index / subSize)).toEqual(n)
          })
        }
      }
    )
  })

  describe('#decode with many sets of keys', () => {
    // Decoding is probabilistic: it depends on the cells of the differences.
    // So it is checked over many sets of keys, with the default parameters.
    test('should decode the differences with the default alpha and hashCount', () => {
      const runs = 50
      let decoded = 0
      for (let run = 0; run < runs; run++) {
        const local = new InvertibleBloomFilter(d)
        const remote = new InvertibleBloomFilter(d)
        const additional: string[] = []
        const missing: string[] = []
        for (let i = 0; i < keys; i++) {
          const key = `run-${run}-key-${i}`
          if (i < keys - d) {
            local.add(key)
            remote.add(key)
          } else if (i % 2 === 0) {
            additional.push(key)
            local.add(key)
          } else {
            missing.push(key)
            remote.add(key)
          }
        }
        const res = local.substract(remote).decode()
        if (res.success) {
          decoded++
          // an element must never be reported on the wrong side
          expect(res.additional.sort()).toEqual(additional.sort())
          expect(res.missing.sort()).toEqual(missing.sort())
        }
      }
      expect(decoded / runs).toBeGreaterThanOrEqual(0.95)
    })
  })

  describe('Cell', () => {
    test('should not be equal to a cell with a longer or a shorter sum', () => {
      const cell = new Cell(Uint8Array.from([1, 2]), 5, 1)
      expect(cell.equals(new Cell(Uint8Array.from([1, 2]), 5, 1))).toBe(true)
      expect(cell.equals(new Cell(Uint8Array.from([1, 2, 3]), 5, 1))).toBe(
        false
      )
      expect(cell.equals(new Cell(Uint8Array.from([1]), 5, 1))).toBe(false)
      expect(new Cell(Uint8Array.from([]), 5, 1).equals(cell)).toBe(false)
    })
  })
})
