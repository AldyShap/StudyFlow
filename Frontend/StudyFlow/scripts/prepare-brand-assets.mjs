import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const source = fs.readFileSync('src/assets/studyflow-logo.png')
const width = source.readUInt32BE(16)
const height = source.readUInt32BE(20)
if (source[24] !== 8 || source[25] !== 6 || source[28] !== 0) throw new Error('Expected non-interlaced 8-bit RGBA PNG')
const compressed = []
for (let offset = 8; offset < source.length;) {
  const length = source.readUInt32BE(offset)
  if (source.toString('ascii', offset + 4, offset + 8) === 'IDAT') compressed.push(source.subarray(offset + 8, offset + 8 + length))
  offset += length + 12
}
const raw = zlib.inflateSync(Buffer.concat(compressed))
const stride = width * 4
const pixels = Buffer.alloc(stride * height)
function paeth(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}
let cursor = 0
for (let y = 0; y < height; y++) {
  const filter = raw[cursor++]
  for (let x = 0; x < stride; x++) {
    const i = y * stride + x
    const a = x >= 4 ? pixels[i - 4] : 0
    const b = y ? pixels[i - stride] : 0
    const c = y && x >= 4 ? pixels[i - stride - 4] : 0
    const predictor = [0, a, b, Math.floor((a + b) / 2), paeth(a, b, c)][filter]
    pixels[i] = (raw[cursor++] + predictor) & 255
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n >>> 0
})
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data])
  let crc = 0xffffffff
  for (const value of body) crc = crcTable[(crc ^ value) & 255] ^ (crc >>> 8)
  const length = Buffer.alloc(4), checksum = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0)
  return Buffer.concat([length, body, checksum])
}
function encode(w, h, rgba) {
  const rows = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) rgba.copy(rows, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  const header = Buffer.alloc(13)
  header.writeUInt32BE(w)
  header.writeUInt32BE(h, 4)
  header[8] = 8
  header[9] = 6
  return Buffer.concat([source.subarray(0, 8), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}
function crop(left, top, w, h, dark = false) {
  const result = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++) {
    pixels.copy(result, y * w * 4, ((y + top) * width + left) * 4, ((y + top) * width + left + w) * 4)
    if (dark) for (let x = 0; x < w; x++) {
      const originalX = left + x, originalY = top + y
      if (originalX >= 528 && originalX < 1028 && originalY >= 395 && originalY < 582) {
        const i = (y * w + x) * 4
        result[i] = 231
        result[i + 1] = 232
        result[i + 2] = 255
      }
      if (originalX >= 1028 && originalY >= 395 && originalY < 582) {
        const i = (y * w + x) * 4
        const lavender = [188, 177, 255]
        for (let channel = 0; channel < 3; channel++) {
          result[i + channel] = Math.round(result[i + channel] * .65 + lavender[channel] * .35)
        }
      }
    }
  }
  return result
}
function resizeSquare(input, w, h, size) {
  const output = Buffer.alloc(size * size * 4)
  const side = Math.max(w, h) + 16
  const dx = (side - w) / 2, dy = (side - h) / 2
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sx = (x + .5) * side / size - dx - .5, sy = (y + .5) * side / size - dy - .5
    const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy
    const color = [0, 0, 0]
    let alpha = 0
    for (let oy = 0; oy < 2; oy++) for (let ox = 0; ox < 2; ox++) {
      const px = ix + ox, py = iy + oy
      if (px < 0 || py < 0 || px >= w || py >= h) continue
      const i = (py * w + px) * 4
      const weight = (ox ? fx : 1 - fx) * (oy ? fy : 1 - fy) * input[i + 3]
      alpha += weight
      for (let c = 0; c < 3; c++) color[c] += input[i + c] * weight
    }
    const target = (y * size + x) * 4
    for (let c = 0; c < 3; c++) output[target + c] = alpha ? Math.round(color[c] / alpha) : 0
    output[target + 3] = Math.round(alpha)
  }
  return output
}
const target = path.resolve('src/assets/brand')
fs.mkdirSync(target, { recursive: true })
for (const dark of [false, true]) {
  fs.writeFileSync(path.join(target, 'studyflow-' + (dark ? 'dark' : 'light') + '.png'), encode(1338, 370, crop(100, 274, 1338, 370, dark)))
}
const icon = crop(100, 274, 415, 370)
fs.writeFileSync(path.join(target, 'studyflow-icon.png'), encode(256, 256, resizeSquare(icon, 415, 370, 256)))
const favicon = encode(64, 64, resizeSquare(icon, 415, 370, 64))
fs.writeFileSync('public/favicon.png', favicon)
fs.writeFileSync('public/favicon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><image width="64" height="64" href="data:image/png;base64,${favicon.toString('base64')}"/></svg>\n`)
