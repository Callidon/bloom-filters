import WritableFilter from '../interfaces/writable-filter'
import BaseFilter from '../base-filter'
import Bucket, {ExportedBucket} from './bucket'
import {
  allocateArray,
  bigIntToNumber,
  exportBigInt,
  getBigIntAbs,
  importBigInt,
  randomInt,
} from '../utils'
import {ExportedBigInt} from '../types'
import {HashableInput} from '../types'

export type ExportedCuckooFilter = {
  _size: number
  _fingerprintLength: number
  _length: number
  _maxKicks: number
  _filter: ExportedBucket<string>[]
  _seed: ExportedBigInt
  _bucketSize: number
}

/**
 * Compute the optimal fingerprint length in bytes for a given bucket size
 * and a false positive rate.
 * @param  {int} size - The filter bucket size
 * @param  {int} rate - The error rate, i.e. 'false positive' rate, targetted by the filter
 * @return {int} The optimal fingerprint length in bytes
 * @private
 */
function computeFingerpintLength(size: number, rate: number): number {
  const f = Math.ceil(Math.log2(1 / rate) + Math.log2(2 * size))
  return Math.ceil(f / 8) // Because we use 64-bits hashes
}

/**
 * Compute the load used to size a cuckoo filter. Section 5.1 of the paper gives the load
 * that can be reached before insertions start to fail: 50%, 84% and 95% for buckets of
 * size 1, 2 and 4. These are limits, so buckets of size 2 and more keep some headroom.
 * @param  bucketSize - The size of the buckets in the filter
 * @return The maximum load
 * @private
 */
function computeMaxLoad(bucketSize: number): number {
  if (bucketSize === 1) {
    return 0.5
  }
  return bucketSize < 4 ? 0.75 : 0.85
}

/**
 * Cuckoo filters improve on Bloom filters by supporting deletion, limited counting,
 * and bounded False positive rate with similar storage efficiency as a standard Bloom filter.
 *
 * Reference: Fan, B., Andersen, D. G., Kaminsky, M., & Mitzenmacher, M. D. (2014, December). Cuckoo filter: Practically better than bloom.
 * In Proceedings of the 10th ACM International on Conference on emerging Networking Experiments and Technologies (pp. 75-88). ACM.
 * @see {@link https://www.cs.cmu.edu/~dga/papers/cuckoo-conext2014.pdf} for more details about Cuckoo filters
 * @author Thomas Minier & Arnaud Grall
 */
export default class CuckooFilter
  extends BaseFilter
  implements WritableFilter<HashableInput>
{
  public _filter: Array<Bucket<string>>
  public _size: number
  public _bucketSize: number
  public _fingerprintLength: number
  public _length: number
  public _maxKicks: number
  /**
   * Constructor
   * @param size - The filter size
   * @param fLength - The length of the fingerprints
   * @param bucketSize - The size of the buckets in the filter
   * @param maxKicks - (optional) The max number of kicks when resolving collision at insertion, default to 1
   */
  constructor(
    size: number,
    fLength: number,
    bucketSize: number,
    maxKicks = 500
  ) {
    super()
    this._filter = allocateArray(size, () => new Bucket(bucketSize))
    this._size = size
    this._bucketSize = bucketSize
    this._fingerprintLength = fLength
    this._length = 0
    this._maxKicks = maxKicks
  }

  /**
   * Return a new optimal CuckooFilter given the number of maximum elements to store and the error rate desired
   * @param  size - The number of items to store
   * @param  errorRate - The desired error rate
   * @param  bucketSize - The number of buckets desired per cell
   * @param  maxKicks - The number of kicks done when a collision occurs
   * @return A Cuckoo Filter optimal for these parameters
   */
  public static create(
    size: number,
    errorRate: number,
    bucketSize = 4,
    maxKicks = 500
  ): CuckooFilter {
    // One more bucket: a small filter has only a few buckets, and an element's
    // two buckets are then often the same one, so inserts fail now and then
    const fl = computeFingerpintLength(bucketSize, errorRate),
      capacity = Math.ceil(size / bucketSize / computeMaxLoad(bucketSize)) + 1
    return new CuckooFilter(capacity, fl, bucketSize, maxKicks)
  }

  /**
   * Build a new optimal CuckooFilter from an iterable with a fixed error rate
   * @param items - Iterable used to populate the filter
   * @param errorRate - The error rate of the filter
   * @param  bucketSize - The number of buckets desired per cell
   * @param  maxKicks - The number of kicks done when a collision occurs
   * @return A new Cuckoo Filter filled with the iterable's elements
   * @throws Error if an element cannot be inserted
   */
  public static from(
    items: Iterable<HashableInput>,
    errorRate: number,
    bucketSize = 4,
    maxKicks = 500
  ): CuckooFilter {
    const array = Array.from(items),
      filter = CuckooFilter.create(
        array.length,
        errorRate,
        bucketSize,
        maxKicks
      )
    array.forEach(item => filter.add(item, true))
    return filter
  }

  /**
   * Get the filter size
   */
  public get size(): number {
    return this._size
  }

  /**
   * Get the filter full size, i.e., the total number of cells
   */
  public get fullSize(): number {
    return this.size * this.bucketSize
  }

  /**
   * Get the filter length, i.e. the current number of elements in the filter
   */
  public get length(): number {
    return this._length
  }

  /**
   * Get the length of the fingerprints in the filter
   */
  public get fingerprintLength(): number {
    return this._fingerprintLength
  }

  /**
   * Get the size of the buckets in the filter
   */
  public get bucketSize(): number {
    return this._bucketSize
  }

  /**
   * Get the max number of kicks when resolving collision at insertion
   */
  public get maxKicks(): number {
    return this._maxKicks
  }

  /**
   * Add an element to the filter, if false is returned, it means that the filter is considered as full.
   * @param element - The element to add
   * @return True if the insertion is a success, False if the filter is full
   * @example
   * ```js
   * const filter = new CuckooFilter(15, 3, 2);
   * filter.add('alice');
   * filter.add('bob');
   * ```
   */
  public add(
    element: HashableInput,
    throwError = false,
    destructive = false
  ): boolean {
    // TODO do the recovery if return false or throw error because we altered values
    const locations = this._locations(element)
    // Store fingerprint in an available empty bucket
    if (this._filter[locations.firstIndex].isFree()) {
      this._filter[locations.firstIndex].add(locations.fingerprint)
    } else if (this._filter[locations.secondIndex].isFree()) {
      this._filter[locations.secondIndex].add(locations.fingerprint)
    } else {
      // Buckets are full, we must relocate one of them
      let index =
          this.random() < 0.5 ? locations.firstIndex : locations.secondIndex,
        movedElement: string = locations.fingerprint
      const logs: Array<[number, number, string | null]> = []
      for (let nbTry = 0; nbTry < this._maxKicks; nbTry++) {
        const rndIndex = randomInt(
            0,
            this._filter[index].length - 1,
            this.random
          ),
          tmp = this._filter[index].at(rndIndex)!
        logs.push([index, rndIndex, tmp])
        this._filter[index].set(rndIndex, movedElement)
        movedElement = tmp
        // MovedElement = this._filter[index].set(rndswapRandom(movedElement, this._rng)
        index = this._alternateIndex(index, movedElement)
        // Add the moved element to the bucket if possible
        if (this._filter[index].isFree()) {
          this._filter[index].add(movedElement)
          this._length++
          return true
        }
      }
      if (!destructive) {
        // Rollback all modified entries to their initial states
        for (let i = logs.length - 1; i >= 0; i--) {
          const log = logs[i]
          this._filter[log[0]].set(log[1], log[2])
        }
      }
      // Considered full
      if (throwError) {
        // Rollback all operations
        throw new Error(
          `The Cuckoo Filter is full, cannot insert element "${element}"`
        )
      } else {
        return false
      }
    }
    this._length++
    return true
  }

  /**
   * Remove an element from the filter
   * @param element - The element to remove
   * @return True if the element has been removed from the filter, False if it wasn't in the filter
   * @example
   * ```js
   * const filter = new CuckooFilter(15, 3, 2);
   * filter.add('alice');
   * filter.add('bob');
   *
   * // remove an element
   * filter.remove('bob');
   * ```
   */
  public remove(element: HashableInput): boolean {
    const locations = this._locations(element)
    if (this._filter[locations.firstIndex].has(locations.fingerprint)) {
      this._filter[locations.firstIndex].remove(locations.fingerprint)
      this._length--
      return true
    } else if (this._filter[locations.secondIndex].has(locations.fingerprint)) {
      this._filter[locations.secondIndex].remove(locations.fingerprint)
      this._length--
      return true
    }
    return false
  }

  /**
   * Test an element for membership
   * @param element - The element to look for in the filter
   * @return False if the element is definitively not in the filter, True is the element might be in the filter
   * @example
   * ```js
   * const filter = new CuckooFilter(15, 3, 2);
   * filter.add('alice');
   *
   * console.log(filter.has('alice')); // output: true
   * console.log(filter.has('bob')); // output: false
   * ```
   */
  public has(element: HashableInput): boolean {
    const locations = this._locations(element)
    return (
      this._filter[locations.firstIndex].has(locations.fingerprint) ||
      this._filter[locations.secondIndex].has(locations.fingerprint)
    )
  }

  /**
   * Return the false positive rate for this cuckoo filter
   * @return The false positive rate
   */
  public rate(): number {
    const load = this._computeHashTableLoad(),
      c = this._fingerprintLength / load.load
    return 2 ** (Math.log2(2 * this._bucketSize) - load.load * c)
  }

  /**
   * Return the load of this filter
   * @return {Object} load: is the load, size is the number of entries, free is the free number of entries, used is the number of entry used
   */
  public _computeHashTableLoad() {
    const max = this._filter.length * this._bucketSize,
      used = this._filter.reduce((acc, val) => acc + val.length, 0)
    return {
      used,
      free: max - used,
      size: max,
      load: used / max,
    }
  }

  /**
   * For a element, compute its fingerprint and the index of its two buckets
   * @param element - The element to hash
   * @return The fingerprint of the element and the index of its two buckets
   * @private
   */
  public _locations(element: HashableInput) {
    const hashes = this._hashing.hashIntAndString(element, this.seed),
      hash = hashes.int
    if (this._fingerprintLength > hashes.string.length) {
      throw new Error(
        `The fingerprint length (${this._fingerprintLength}) is higher than the hash length (${hashes.string.length}). Please reduce the fingerprint length or report if it is an unexpected behavior.`
      )
    }
    const fingerprint = hashes.string.substring(0, this._fingerprintLength),
      firstIndex = bigIntToNumber(getBigIntAbs(hash) % BigInt(this._size))
    return {
      fingerprint,
      firstIndex,
      secondIndex: this._alternateIndex(firstIndex, fingerprint),
    }
  }

  /**
   * Compute the index of the other bucket of a fingerprint. It only depends on the fingerprint and
   * the index of the bucket it is in, and going from one bucket to the other works in both directions.
   * The XOR of the paper does that only if the number of buckets is a power of two.
   * @param index - The index of one of the two buckets
   * @param fingerprint - The fingerprint
   * @return The index of the other bucket
   * @private
   */
  public _alternateIndex(index: number, fingerprint: string): number {
    const size = BigInt(this._size),
      hash = getBigIntAbs(this._hashing.hashAsInt(fingerprint, this.seed))
    return bigIntToNumber(((hash % size) - BigInt(index) + size) % size)
  }

  /**
   * Check if another Cuckoo filter is equal to this one
   * @param  filter - The cuckoo filter to compare to this one
   * @return True if they are equal, false otherwise
   */
  public equals(filter: CuckooFilter): boolean {
    let i = 0,
      res = true
    while (res && i < this._filter.length) {
      const bucket = this._filter[i]
      if (!filter._filter[i].equals(bucket)) {
        res = false
      }
      i++
    }
    return res
  }

  /**
   * Save this filter in JSON format
   * @returns
   */
  public saveAsJSON(): ExportedCuckooFilter {
    return {
      _size: this._size,
      _fingerprintLength: this._fingerprintLength,
      _length: this._length,
      _maxKicks: this._maxKicks,
      _filter: this._filter.map(f => f.saveAsJSON()),
      _seed: exportBigInt(this._seed),
      _bucketSize: this._bucketSize,
    }
  }

  /**
   * Import a JSON exported filter into a new CuckooFilter instance
   * @param element - The JSON exported object to import
   * @returns
   */
  public static fromJSON(element: ExportedCuckooFilter): CuckooFilter {
    const filter = new CuckooFilter(
      element._size,
      element._fingerprintLength,
      element._bucketSize,
      element._maxKicks as number | undefined
    )
    filter.seed = importBigInt(element._seed)
    filter._length = element._length
    filter._filter = element._filter.map(e => Bucket.fromJSON<string>(e))
    return filter
  }
}
