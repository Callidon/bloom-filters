import {expect, test, describe} from '@jest/globals'
import CuckooFilter from 'bloom-filters/cuckoo/cuckoo-filter'
import {bigIntToNumber, getBigIntAbs} from 'bloom-filters/utils'

describe('CuckooFilter', () => {
  describe('#_locations', () => {
    test('should compute the fingerprint and indexes for an element', () => {
      const filter = new CuckooFilter(15, 3, 2, 1)
      const element = 'foo'
      const hashes = filter._hashing.hashIntAndString(element, filter.seed)
      const hash = hashes.int
      const fingerprint = hashes.string.substring(0, 3)

      const firstIndex = bigIntToNumber(
        getBigIntAbs(hash) % BigInt(filter.size)
      )
      const secondIndex = filter._alternateIndex(firstIndex, fingerprint)
      const locations = filter._locations(element)
      expect(locations.fingerprint).toBe(fingerprint)
      expect(locations.firstIndex).toBe(firstIndex)
      expect(locations.secondIndex).toBe(secondIndex)
    })

    test('should find each of the two buckets from the other one', () => {
      for (const size of [1, 2, 10, 15, 16, 101]) {
        const filter = new CuckooFilter(size, 3, 2)
        for (let i = 0; i < 50; i++) {
          const {fingerprint, firstIndex, secondIndex} = filter._locations(
            '' + i
          )
          expect(secondIndex).toBeGreaterThanOrEqual(0)
          expect(secondIndex).toBeLessThan(size)
          expect(filter._alternateIndex(firstIndex, fingerprint)).toBe(
            secondIndex
          )
          expect(filter._alternateIndex(secondIndex, fingerprint)).toBe(
            firstIndex
          )
        }
      }
    })
  })

  describe('#add', () => {
    test('should add element to the filter with #add', () => {
      const filter = CuckooFilter.create(15, 0.01)
      let nbElements = 0
      filter.add('alice')
      filter.add('bob')
      expect(filter.length).toEqual(2)
      filter._filter.forEach(bucket => {
        nbElements += bucket.length
      })
      expect(nbElements).toEqual(2)
    })

    test('should store ane element accross two different buckets', () => {
      const filter = CuckooFilter.create(15, 0.01, 2)
      const element = 'foo'
      let nbElements = 0

      const locations = filter._locations(element)
      // fill up all buckets (needs 4 insertions since bucket size = 2)
      filter.add(element)
      filter.add(element)
      filter.add(element)
      filter.add(element)

      // assert that buckets are full
      expect(filter._filter[locations.firstIndex].isFree()).toEqual(false)
      expect(filter._filter[locations.secondIndex].isFree()).toEqual(false)

      nbElements +=
        filter._filter[locations.firstIndex].length +
        filter._filter[locations.secondIndex].length
      expect(nbElements).toEqual(4)
    })

    test('should perform random kicks when both buckets are full', () => {
      const filter = new CuckooFilter(15, 3, 1, 1)
      const element = 'foo'
      let nbElements = 0
      const locations = filter._locations(element)
      // artificially fills up the two possible buckets with dumb values
      filter._filter[locations.firstIndex].add('xyz')
      filter._filter[locations.secondIndex].add('lol')
      filter._length += 2
      expect(filter.add(element)).toEqual(true)

      filter._filter.forEach(bucket => {
        if (bucket.length > 0) {
          expect(['xyz', 'lol', locations.fingerprint]).toContain(
            bucket._elements[0]
          )
          nbElements += bucket.length
        }
      })
      expect(filter.length).toEqual(3)
      expect(nbElements).toEqual(3)
    })

    test("should reject elements that can't be inserted when filter is full", () => {
      const filter = new CuckooFilter(1, 3, 1)
      const element = 'foo'
      filter.add(element)
      expect(filter.add(element, false, true)).toEqual(false)
    })

    test('should not rollback to its initial state in case the filter is full with option add(x, false, true)', () => {
      // maxKicks = 1: with more kicks, the kicks can undo each other in buckets of size 1,
      // and the filter would end up unchanged
      const filter = new CuckooFilter(10, 3, 1, 1)
      for (let i = 0; filter._filter.some(bucket => bucket.isFree()); i++) {
        filter.add('' + i)
      }
      const snapshot = JSON.stringify(filter.saveAsJSON())
      expect(filter.add('l', false, true)).toEqual(false)
      const snapshot2 = JSON.stringify(filter.saveAsJSON())
      expect(snapshot).not.toEqual(snapshot2)
      expect(
        filter.equals(CuckooFilter.fromJSON(JSON.parse(snapshot)))
      ).toEqual(false)
    })

    test('should rollback to its initial state in case the filter is full', () => {
      const filter = new CuckooFilter(10, 3, 1)
      for (let i = 0; filter._filter.some(bucket => bucket.isFree()); i++) {
        filter.add('' + i)
      }
      const snapshot = JSON.stringify(filter.saveAsJSON())
      expect(filter.add('l')).toEqual(false)
      const snapshot2 = JSON.stringify(filter.saveAsJSON())
      expect(snapshot).toEqual(snapshot2)
    })
  })

  describe('#remove', () => {
    test('should remove exisiting elements from the filter', () => {
      const filter = new CuckooFilter(15, 3, 1)
      const element = 'foo'
      const locations = filter._locations(element)

      filter.add(element)
      expect(filter.remove(element)).toEqual(true)
      expect(filter._filter[locations.firstIndex].length).toEqual(0)
    })

    test('should look inside every possible bucket', () => {
      const filter = new CuckooFilter(15, 3, 1)
      const element = 'foo'
      const locations = filter._locations(element)

      filter.add(element)
      filter.add(element)
      expect(filter.remove(element)).toEqual(true)
      expect(filter._filter[locations.firstIndex].length).toEqual(0)
      expect(filter.remove(element)).toEqual(true)
      expect(filter._filter[locations.secondIndex].length).toEqual(0)
    })

    test('should fail to remove elements that are not in the filter', () => {
      const filter = new CuckooFilter(15, 3, 1)
      filter.add('foo')
      expect(filter.remove('moo')).toEqual(false)
    })
  })

  describe('#has', () => {
    test('should return True when an element may be in the filter', () => {
      const filter = new CuckooFilter(15, 3, 1)
      filter.add('foo')
      expect(filter.has('foo')).toEqual(true)
    })

    test('should return False when an element is definitively not in the filter', () => {
      const filter = new CuckooFilter(15, 3, 1)
      filter.add('foo')
      expect(filter.has('moo')).toEqual(false)
    })

    test('should look inside every possible bucket', () => {
      const filter = new CuckooFilter(15, 3, 1)
      filter.add('foo')
      filter.add('foo')
      filter.remove('foo')
      expect(filter.has('foo')).toEqual(true)
    })

    test('issue#(https://github.com/Callidon/bloom-filters/issues/9)', () => {
      const filter = CuckooFilter.create(15, 0.01)
      filter.add('alice')
      filter.add('andrew')
      filter.add('bob')
      filter.add('sam')

      filter.add('alice')
      filter.add('andrew')
      filter.add('bob')
      filter.add('sam')
      // lookup for some data
      const one = filter.has('samx') // output: false [ok]
      expect(one).toEqual(false)
      const two = filter.has('samy') // output: true [?]
      expect(two).toEqual(false)
      const three = filter.has('alice') // output: true [ok]
      expect(three).toEqual(true)
      const four = filter.has('joe') // output: true [?]
      expect(four).toEqual(false)
      const five = filter.has('joe') // output: true [?]
      expect(five).toEqual(false)
    })
  })

  describe('#saveAsJSON', () => {
    const filter = new CuckooFilter(15, 3, 2)
    filter.add('alice')
    filter.add('bob')

    test('should export a cuckoo filter to a JSON object', () => {
      const exported = filter.saveAsJSON()
      expect(exported._size).toEqual(filter.size)
      expect(exported._fingerprintLength).toEqual(filter.fingerprintLength)
      expect(exported._length).toEqual(filter.length)
      expect(exported._maxKicks).toEqual(filter.maxKicks)
      expect(exported._filter).toEqual(filter._filter.map(b => b.saveAsJSON()))
    })

    test('should create a cuckoo filter from a JSON export', () => {
      const exported = filter.saveAsJSON()
      const newFilter = CuckooFilter.fromJSON(exported)
      expect(newFilter.seed).toEqual(filter.seed)
      expect(newFilter.size).toEqual(filter.size)
      expect(newFilter.fingerprintLength).toEqual(filter.fingerprintLength)
      expect(newFilter.length).toEqual(filter.length)
      expect(newFilter.maxKicks).toEqual(filter.maxKicks)
      expect(
        newFilter._filter.every((b, index) => filter._filter[index].equals(b))
      ).toEqual(true)
    })
  })
  describe('#from', () => {
    test.each([
      [10, 4],
      [100, 4],
      [1000, 4],
      [100, 2],
      [1000, 2],
    ])(
      'should contain all of %d elements, bucketSize = %d',
      (max, bucketSize) => {
        const items = Array.from({length: max}, (_, i) => '' + i)
        const filter = CuckooFilter.from(items, 0.01, bucketSize)
        for (const item of items) {
          expect(filter.has(item)).toEqual(true)
        }
        expect(filter.length).toEqual(max)
      }
    )

    test('should throw when an element cannot be inserted', () => {
      // the same element has the same two buckets each time, so only 2 * 4 copies fit
      expect(() => CuckooFilter.from(Array(9).fill('alice'), 0.01)).toThrow()
    })
  })

  describe('#create', () => {
    test.each([
      [10, 4],
      [50, 4],
      [100, 4],
      [1000, 4],
      [1000, 2],
    ])(
      'should contain all of %d elements, bucketSize = %d',
      (max, bucketSize) => {
        const filter = CuckooFilter.create(max, 0.01, bucketSize)
        for (let i = 0; i < max; i++) {
          expect(filter.add('' + i)).toEqual(true)
        }
        for (let i = 0; i < max; i++) {
          expect(filter.has('' + i)).toEqual(true)
        }
        expect(filter.length).toEqual(max)
      }
    )

    test('should fit 10 and 20 elements with seeds 0 to 199', () => {
      // small filters have few buckets, and an element's two buckets are often the same one
      for (const max of [10, 20]) {
        for (let seed = 0; seed < 200; seed++) {
          const filter = CuckooFilter.create(max, 0.01)
          filter.seed = BigInt(seed)
          for (let i = 0; i < max; i++) {
            expect(filter.add('' + i)).toEqual(true)
          }
        }
      }
    })
  })

  describe('Performance test', () => {
    const max = 20
    const rate = 0.000000000000000001
    const bucketSize = 1
    test(
      'should not return an error when inserting and asking for ' +
        max +
        ' elements, rate = ' +
        rate +
        ', bucketSize = ' +
        bucketSize,
      () => {
        const filter = CuckooFilter.create(max, rate, bucketSize, 500)
        for (let i = 0; i < max; i++) {
          expect(filter.add('' + i)).toEqual(true)
        }
        let current
        let falsePositive = 0
        let tries = 0
        for (let i = max; i < max * 11; ++i) {
          tries++
          current = i
          const has = filter.has('' + current)
          if (has) falsePositive++
        }
        const currentrate = falsePositive / tries
        expect(currentrate).toBeCloseTo(rate, rate)
      }
    )
  })
})
