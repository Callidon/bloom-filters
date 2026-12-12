import BaseFilter from '../base-filter.js'
import WritableFilter from '../interfaces/writable-filter.js'
import Cell, {ExportedCell} from './cell.js'
import {allocateArray, exportBigInt, importBigInt} from '../utils.js'
import {ExportedBigInt} from '../types.js'
import {xxh64} from '#xxhash'
import {SeedType} from '../types.js'

/**
 * Hash a value into 128 bits, as an hexadecimal string of 32 characters.
 * It is made of two XXH64 hashes with different seeds.
 * @param value - The value to hash
 * @param seed - The seed of the hash function
 * @return The hash as an hexadecimal string
 */
function hash128(value: Uint8Array, seed: bigint): string {
  const high = xxh64(value, seed),
    low = xxh64(value, seed + 0x9e3779b97f4a7c15n)
  return (
    high.toString(16).padStart(16, '0') + low.toString(16).padStart(16, '0')
  )
}

/**
 * The reason why an Invertible Bloom Lookup Table decoding operation has failed
 */
export type IBLTDecodingErrorReason = {
  cells: Cell[]
  iblt: InvertibleBloomFilter
  decoded: number
}

/**
 * The results of decoding an Invertible Bloom Lookup Table
 */
export type IBLTDecodingResults = {
  success: boolean
  reason?: IBLTDecodingErrorReason
  additional: string[]
  missing: string[]
}

export type ExportedInvertibleBloomFilter = {
  _size: number
  _hashCount: number
  _elements: ExportedCell[]
  _differences: number
  _alpha: number
  _seed: ExportedBigInt
}

/**
 * An Invertible Bloom Lookup Table is a space-efficient and probabilistic data-structure for solving the set-difference problem efficiently without the use of logs or other prior context. It computes the set difference with communication proportional to the size of the difference between the sets being compared.
 * They can simultaneously calculate D(A−B) and D(B−A) using O(d) space. This data structure encodes sets in a fashion that is similar in spirit to Tornado codes’ construction [6], in that it randomly combines elements using the XOR function
 * Reference: Eppstein, D., Goodrich, M. T., Uyeda, F., & Varghese, G. (2011). What's the difference? Efficient set reconciliation without prior context. ACM SIGCOMM Computer Communication Review, 41(4), 218-229.
 * @see {@link https://conferences.sigcomm.org/sigcomm/2011/papers/sigcomm/p218.pdf} for more details about Invertible Bloom Lookup Tables
 * @author Arnaud Grall
 * @author Thomas Minier
 */
export default class InvertibleBloomFilter
  extends BaseFilter
  implements WritableFilter<string>
{
  public _size: number
  public _differences: number
  public _alpha: number
  public _hashCount: number
  public _elements: Cell[]

  public static encoder = new TextEncoder()
  public static decoder = new TextDecoder()

  /**
   * Construct an Invertible Bloom Lookup Table
   * @param differences the expected number of differences
   * @param alpha the ratio used for determining the number of cells in the IBLT
   * @param hashCount the number of hash functions used
   * @param seed (Optional) the seed to assign to the IBLT and its cells
   */
  constructor(differences: number, alpha = 2, hashCount = 6, seed?: SeedType) {
    super()
    if (seed) {
      this.seed = seed
    }
    this._differences = differences
    this._alpha = alpha
    this._hashCount = hashCount
    this._size = Math.ceil(differences * alpha)
    this._size += this._hashCount - (this._size % this._hashCount)
    this._elements = allocateArray(this._size, () => Cell.empty())
  }

  /**
   * Get the number of elements added in the filter
   * Complexity in time: O(alpha*d)
   */
  public get length(): number {
    return this._elements.reduce((a, b) => a + b._count, 0) / this._hashCount
  }

  /**
   * Add an element to the InvertibleBloomFilter
   * @param element - The element to insert
   */
  public add(element: string): void {
    const value = InvertibleBloomFilter.encoder.encode(element),
      hash = this.genHash(element)
    for (const index of this.genIndexes(element)) {
      this._elements[index].add(value, hash)
    }
  }

  /**
   * Remove an element from the filter
   * @param element - The element to remove
   * @return True if the element has been removed, False otheriwse
   */
  public remove(element: string): boolean {
    const value = InvertibleBloomFilter.encoder.encode(element),
      hash = this.genHash(element)
    for (const index of this.genIndexes(element)) {
      const cell = new Cell(value, hash, 1)
      this._elements[index] = this._elements[index].xorm(cell)
    }
    return true
  }

  /**
   * Test if an item is in the filter.
   * @param  element - The element to test
   * @return False if the element is not in the filter, true if "may be" in the filter.
   */
  public has(element: string): boolean {
    const indexes = this.genIndexes(element)
    for (const index of indexes) {
      if (this._elements[index]._count === 0) {
        return false
      }
    }
    return true
  }

  /**
   * List all entries from the filter
   * @return A list of entries in this filter
   */
  public listEntries(): string[] {
    const copy = InvertibleBloomFilter.fromJSON(this.saveAsJSON()),
      result: string[] = []

    let cell: Cell | undefined
    while (
      (cell = copy._elements.find(c => c._count === 1 || c._count === -1))
    ) {
      const value = InvertibleBloomFilter.decoder.decode(cell._idSum)
      result.push(value)
      copy.remove(value)
    }
    return result
  }

  /**
   * Substract the filter with another {@link InvertibleBloomFilter}, and returns the resulting filter.
   * @param  iblt - The filter to substract with
   * @return A new InvertibleBloomFilter which is the XOR of the local and remote one
   */
  public substract(iblt: InvertibleBloomFilter): InvertibleBloomFilter {
    if (this._size !== iblt._size) {
      throw new Error(
        'The two Invertible Bloom Filters must be of the same size'
      )
    }
    const res = new InvertibleBloomFilter(
      iblt._differences,
      iblt._alpha,
      iblt._hashCount,
      this.seed
    )
    for (let i = 0; i < this._size; ++i) {
      res._elements[i] = this._elements[i].xorm(iblt._elements[i])
    }
    return res
  }

  public genHash(element: string): number {
    const value = InvertibleBloomFilter.encoder.encode(element),
      hash = hash128(value, BigInt(125)),
      match = hash.match(/../g)!,
      digest = new Uint8Array(match.map(h => parseInt(h, 16)))
    let h = 0
    for (let j = 0; j < 4; j++) {
      h <<= 8
      h |= digest[j] & 0xff
    }
    return h
  }

  /**
   * Compute the indexes of the cells of an element: one per hash function, all distinct
   * @param element - The element to hash
   * @return The indexes of the cells of the element
   */
  public genIndexes(element: string): number[] {
    const value = InvertibleBloomFilter.encoder.encode(element),
      indexes = new Array<number>(this._hashCount)
    let k = 0,
      salt = BigInt(0)
    while (k < this._hashCount) {
      const hash = hash128(value, salt),
        match = hash.match(/../g)!,
        digest = new Uint8Array(match.map(h => parseInt(h, 16)))
      salt++

      for (let i = 0; i < digest.length / 4 && k < this._hashCount; i++) {
        let h = 0
        for (let j = i * 4; j < i * 4 + 4; j++) {
          h <<= 8
          h |= digest[j] & 0xff
        }
        indexes[k] = h
        k++
      }
    }
    // The table is split in one sub-table per hash function, and the i-th
    // index goes in the i-th sub-table. So the indexes of an element are always
    // distinct, as required by the decoding: an element added twice in the
    // same cell is counted twice but disappears from its XOR sums.
    // The constructor makes the size a multiple of the number of hash functions.
    const subSize = this._size / this._hashCount
    return indexes.map((idx, i) => i * subSize + ((idx >>> 0) % subSize))
  }

  /**
   * Test if the cell is "Pure".
   * A pure cell is a cell with a counter equal to 1 or -1, and the hash of the idSum is equal to the hashSum
   * @return True if the cell is pure, False otherwise
   */
  public isCellPure(cell: Cell): boolean {
    return (
      (cell._count === 1 || cell._count == -1) &&
      this.genHash(InvertibleBloomFilter.decoder.decode(cell._idSum)) ===
        cell._hashSum
    )
  }

  /**
   * Decode an InvertibleBloomFilter based on its substracted version
   * @return The results of the deconding process
   */
  public decode(
    additional: string[] = [],
    missing: string[] = []
  ): IBLTDecodingResults {
    const pureCells = new Array<number>()
    for (let i = 0; i < this._elements.length; i++) {
      if (this.isCellPure(this._elements[i])) {
        pureCells.push(i)
      }
    }

    let cell: Cell | undefined
    while (pureCells.length > 0) {
      const idx: number = pureCells.shift()!
      cell = this._elements[idx]
      if (!this.isCellPure(cell)) {
        continue
      }
      const id = cell._idSum,
        value = InvertibleBloomFilter.decoder.decode(id),
        c = cell._count
      if (c > 0) {
        additional.push(value)
      } else {
        missing.push(value)
      }
      const hash = this.genHash(value)
      for (const index of this.genIndexes(value)) {
        this._elements[index] = this._elements[index].xorm(
          new Cell(id, hash, c)
        )
        if (this.isCellPure(this._elements[index])) {
          pureCells.push(index)
        }
      }
    }

    if (this._elements.some(c => this.isCellPure(c))) {
      throw new Error('Please report: should not have pure cells at this point')
    }

    if (this._elements.some(e => !e.isEmpty())) {
      const res = {
        success: false,
        reason: {
          cells: this._elements.filter(e => !e.isEmpty()),
          iblt: this,
          decoded: missing.length + additional.length,
        },
        additional,
        missing,
      }
      return res
    }
    return {
      success: true,
      additional,
      missing,
    }
  }

  public saveAsJSON(): ExportedInvertibleBloomFilter {
    return {
      _alpha: this._alpha,
      _differences: this._differences,
      _elements: this._elements.map(e => e.saveAsJSON()),
      _size: this._size,
      _hashCount: this._hashCount,
      _seed: exportBigInt(this._seed),
    }
  }

  public static fromJSON(
    element: ExportedInvertibleBloomFilter
  ): InvertibleBloomFilter {
    const filter = new InvertibleBloomFilter(
      element._differences,
      element._alpha,
      element._hashCount,
      importBigInt(element._seed)
    )
    filter._elements = element._elements.map(e => Cell.fromJSON(e))
    return filter
  }
}
