const mediumEccWords = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28]
const mediumBlocks = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49]

function rawWordCount(version: number) {
  let modules = (16 * version + 128) * version + 64
  if (version >= 2) {
    const alignmentCount = Math.floor(version / 7) + 2
    modules -= (25 * alignmentCount - 10) * alignmentCount - 55
    if (version >= 7) modules -= 36
  }
  return Math.floor(modules / 8)
}

function multiplyField(left: number, right: number) {
  let product = 0
  for (let bit = 7; bit >= 0; bit--) {
    product = (product << 1) ^ ((product & 128) ? 0x11d : 0)
    if ((right >>> bit) & 1) product ^= left
  }
  return product
}

function encodeWords(payload: Uint8Array, version: number) {
  const eccLength = mediumEccWords[version]
  const blockCount = mediumBlocks[version]
  const wordCount = rawWordCount(version)
  const dataCount = wordCount - eccLength * blockCount
  const bits: number[] = []
  const appendBits = (value: number, length: number) => {
    for (let bit = length - 1; bit >= 0; bit--) bits.push((value >>> bit) & 1)
  }
  appendBits(4, 4)
  appendBits(payload.length, version < 10 ? 8 : 16)
  for (const value of payload) appendBits(value, 8)
  appendBits(0, Math.min(4, dataCount * 8 - bits.length))
  while (bits.length % 8) bits.push(0)
  const data: number[] = []
  for (let offset = 0; offset < bits.length; offset += 8)
    data.push(bits.slice(offset, offset + 8).reduce((value, bit) => value * 2 + bit, 0))
  for (let pad = 0; data.length < dataCount; pad++) data.push(pad % 2 ? 0x11 : 0xec)

  let generator = [1]
  let root = 1
  for (let degree = 0; degree < eccLength; degree++) {
    const next = Array<number>(generator.length + 1).fill(0)
    generator.forEach((value, index) => {
      next[index] ^= value
      next[index + 1] ^= multiplyField(value, root)
    })
    generator = next
    root = multiplyField(root, 2)
  }
  const shortBlocks = blockCount - wordCount % blockCount
  const shortDataLength = Math.floor(wordCount / blockCount) - eccLength
  const blocks: { data: number[]; ecc: number[] }[] = []
  let offset = 0
  for (let index = 0; index < blockCount; index++) {
    const block = data.slice(offset, offset + shortDataLength + (index >= shortBlocks ? 1 : 0))
    offset += block.length
    const remainder = [...block, ...Array<number>(eccLength).fill(0)]
    for (let position = 0; position < block.length; position++) {
      const factor = remainder[position]
      for (let term = 0; term < generator.length; term++)
        remainder[position + term] ^= multiplyField(generator[term], factor)
    }
    blocks.push({ data: block, ecc: remainder.slice(-eccLength) })
  }
  const interleaved: number[] = []
  for (let index = 0; index <= shortDataLength; index++)
    for (const block of blocks) if (index < block.data.length) interleaved.push(block.data[index])
  for (let index = 0; index < eccLength; index++)
    for (const block of blocks) interleaved.push(block.ecc[index])
  return interleaved
}

export function generateVietQrSvg(payload: string): { size: number; path: string } {
  if (!payload) throw new RangeError('QR payload must not be empty')
  const bytes = new TextEncoder().encode(payload)
  let version = 1
  while (version <= 40) {
    const capacity = rawWordCount(version) - mediumEccWords[version] * mediumBlocks[version]
    if (4 + (version < 10 ? 8 : 16) + bytes.length * 8 <= capacity * 8) break
    version++
  }
  if (version > 40) throw new RangeError('QR payload exceeds byte-mode capacity')
  const size = version * 4 + 17
  const modules = Array.from({ length: size }, () => Array<boolean>(size).fill(false))
  const reserved = Array.from({ length: size }, () => Array<boolean>(size).fill(false))
  const put = (column: number, row: number, dark: boolean) => {
    if (column < 0 || row < 0 || column >= size || row >= size) return
    modules[row][column] = dark
    reserved[row][column] = true
  }
  for (let position = 0; position < size; position++) {
    put(6, position, position % 2 === 0)
    put(position, 6, position % 2 === 0)
  }
  for (const [centerColumn, centerRow] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let row = -4; row <= 4; row++) {
      for (let column = -4; column <= 4; column++) {
        const distance = Math.max(Math.abs(column), Math.abs(row))
        put(centerColumn + column, centerRow + row, distance !== 2 && distance !== 4)
      }
    }
  }
  if (version >= 2) {
    const count = Math.floor(version / 7) + 2
    const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2
    const positions = [6]
    for (let center = size - 7; positions.length < count; center -= step) positions.splice(1, 0, center)
    for (const centerRow of positions) {
      for (const centerColumn of positions) {
        if ((centerColumn === 6 && (centerRow === 6 || centerRow === size - 7)) || (centerRow === 6 && centerColumn === size - 7)) continue
        for (let row = -2; row <= 2; row++)
          for (let column = -2; column <= 2; column++)
            put(centerColumn + column, centerRow + row, Math.max(Math.abs(row), Math.abs(column)) !== 1)
      }
    }
  }
  let formatRemainder = 0
  for (let index = 0; index < 10; index++) formatRemainder = (formatRemainder << 1) ^ ((formatRemainder >>> 9) * 0x537)
  const format = formatRemainder ^ 0x5412
  const formatBit = (index: number) => Boolean((format >>> index) & 1)
  for (let index = 0; index <= 5; index++) put(8, index, formatBit(index))
  put(8, 7, formatBit(6))
  put(8, 8, formatBit(7))
  put(7, 8, formatBit(8))
  for (let index = 9; index < 15; index++) put(14 - index, 8, formatBit(index))
  for (let index = 0; index < 8; index++) put(size - 1 - index, 8, formatBit(index))
  for (let index = 8; index < 15; index++) put(8, size - 15 + index, formatBit(index))
  put(8, size - 8, true)
  if (version >= 7) {
    let remainder = version
    for (let index = 0; index < 12; index++) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25)
    const information = (version << 12) | remainder
    for (let index = 0; index < 18; index++) {
      const column = size - 11 + index % 3
      const row = Math.floor(index / 3)
      put(column, row, Boolean((information >>> index) & 1))
      put(row, column, Boolean((information >>> index) & 1))
    }
  }
  const words = encodeWords(bytes, version)
  let bitIndex = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    const upward = ((right + 1) & 2) === 0
    for (let position = 0; position < size; position++) {
      const row = upward ? size - position - 1 : position
      for (let column = right; column >= right - 1; column--) {
        if (reserved[row][column]) continue
        const dark = bitIndex < words.length * 8 && Boolean((words[bitIndex >>> 3] >>> (7 - bitIndex % 8)) & 1)
        modules[row][column] = dark !== ((row + column) % 2 === 0)
        bitIndex++
      }
    }
  }
  const segments: string[] = []
  modules.forEach((row, rowIndex) => {
    for (let column = 0; column < size; column++) {
      if (!row[column]) continue
      const start = column
      while (column + 1 < size && row[column + 1]) column++
      const width = column - start + 1
      segments.push(`M${start + 4},${rowIndex + 4}h${width}v1h-${width}z`)
    }
  })
  return { size: size + 8, path: segments.join('') }
}
