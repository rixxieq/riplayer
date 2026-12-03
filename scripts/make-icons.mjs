// Generates the app icon (PNG + ICO) and taskbar thumbnail glyphs without any image deps.
// Usage: node scripts/make-icons.mjs
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')

// ---------------------------------------------------------------- png encoder
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}
function ico(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  const entries = []
  let offset = 6 + images.length * 16
  for (const { size, data } of images) {
    const e = Buffer.alloc(16)
    e[0] = size >= 256 ? 0 : size
    e[1] = size >= 256 ? 0 : size
    e.writeUInt16LE(1, 4)
    e.writeUInt16LE(32, 6)
    e.writeUInt32LE(data.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += data.length
    entries.push(e)
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)])
}

// ---------------------------------------------------------------- sdf helpers
const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
const mix = (a, b, t) => a + (b - a) * t
function sdRoundBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r
  const qy = Math.abs(py - cy) - hh + r
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}
function sdTri(px, py, [x0, y0], [x1, y1], [x2, y2]) {
  const e0 = [x1 - x0, y1 - y0], e1 = [x2 - x1, y2 - y1], e2 = [x0 - x2, y0 - y2]
  const v0 = [px - x0, py - y0], v1 = [px - x1, py - y1], v2 = [px - x2, py - y2]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
  const pq = (v, e) => {
    const t = clamp(dot(v, e) / dot(e, e), 0, 1)
    return [v[0] - e[0] * t, v[1] - e[1] * t]
  }
  const pq0 = pq(v0, e0), pq1 = pq(v1, e1), pq2 = pq(v2, e2)
  const s = Math.sign(e0[0] * e2[1] - e0[1] * e2[0])
  const d0 = [dot(pq0, pq0), s * (v0[0] * e0[1] - v0[1] * e0[0])]
  const d1 = [dot(pq1, pq1), s * (v1[0] * e1[1] - v1[1] * e1[0])]
  const d2 = [dot(pq2, pq2), s * (v2[0] * e2[1] - v2[1] * e2[0])]
  const dx = Math.min(d0[0], d1[0], d2[0])
  const dy = Math.min(d0[1], d1[1], d2[1])
  return -Math.sqrt(dx) * Math.sign(dy)
}
const cov = (d, px) => clamp(0.5 - d / px, 0, 1)

/** shader(u, v, px) -> [r, g, b, a] (0..1, straight alpha) */
function render(size, shader) {
  const buf = Buffer.alloc(size * size * 4)
  const px = 1 / size
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = shader((x + 0.5) / size, (y + 0.5) / size, px)
      const i = (y * size + x) * 4
      buf[i] = Math.round(clamp(r, 0, 1) * 255)
      buf[i + 1] = Math.round(clamp(g, 0, 1) * 255)
      buf[i + 2] = Math.round(clamp(b, 0, 1) * 255)
      buf[i + 3] = Math.round(clamp(a, 0, 1) * 255)
    }
  return buf
}

// ---------------------------------------------------------------- app icon
const C1 = [0x8b / 255, 0x5c / 255, 0xf6 / 255] // violet
const C2 = [0xec / 255, 0x48 / 255, 0x99 / 255] // pink
const C3 = [0xf9 / 255, 0x73 / 255, 0x16 / 255] // orange glow
function appIcon(u, v, px) {
  const bg = sdRoundBox(u, v, 0.5, 0.5, 0.46, 0.46, 0.2)
  const a = cov(bg, px)
  if (a <= 0) return [0, 0, 0, 0]
  const t = clamp((u * 0.55 + v * 0.45), 0, 1)
  let col = [0, 1, 2].map((i) => mix(C1[i], C2[i], t))
  const glow = clamp(1 - Math.hypot(u - 0.85, v - 0.9) / 0.55, 0, 1) ** 2
  col = col.map((c, i) => mix(c, C3[i], glow * 0.55))
  const hl = clamp(1 - Math.hypot(u - 0.2, v - 0.12) / 0.6, 0, 1) ** 2 * 0.25
  col = col.map((c) => c + hl)
  // vinyl ring + play glyph
  const r = Math.hypot(u - 0.5, v - 0.5)
  const ring = Math.abs(r - 0.285) - 0.028
  const tri = sdTri(u, v, [0.435, 0.355], [0.435, 0.645], [0.665, 0.5]) - 0.018
  const fg = Math.max(cov(ring, px) * 0.95, cov(tri, px))
  col = col.map((c) => mix(c, 1, fg))
  return [...col, a]
}

// ---------------------------------------------------------------- thumbnail glyphs (white)
const white = (d, px) => [1, 1, 1, cov(d, px)]
const glyphs = {
  play: (u, v, px) => white(sdTri(u, v, [0.3, 0.2], [0.3, 0.8], [0.8, 0.5]) - 0.04, px),
  pause: (u, v, px) =>
    white(Math.min(sdRoundBox(u, v, 0.34, 0.5, 0.09, 0.3, 0.04), sdRoundBox(u, v, 0.66, 0.5, 0.09, 0.3, 0.04)), px),
  next: (u, v, px) =>
    white(Math.min(sdTri(u, v, [0.2, 0.22], [0.2, 0.78], [0.62, 0.5]) - 0.03, sdRoundBox(u, v, 0.74, 0.5, 0.06, 0.28, 0.03)), px),
  prev: (u, v, px) =>
    white(Math.min(sdTri(u, v, [0.8, 0.22], [0.8, 0.78], [0.38, 0.5]) - 0.03, sdRoundBox(u, v, 0.26, 0.5, 0.06, 0.28, 0.03)), px)
}

fs.mkdirSync(path.join(ROOT, 'resources'), { recursive: true })
fs.mkdirSync(path.join(ROOT, 'build'), { recursive: true })

fs.writeFileSync(path.join(ROOT, 'resources', 'icon.png'), png(256, render(256, appIcon)))
fs.writeFileSync(path.join(ROOT, 'build', 'icon.png'), png(512, render(512, appIcon)))
fs.writeFileSync(
  path.join(ROOT, 'build', 'icon.ico'),
  ico([16, 24, 32, 48, 64, 128, 256].map((s) => ({ size: s, data: png(s, render(s, appIcon)) })))
)
for (const [name, fn] of Object.entries(glyphs)) {
  fs.writeFileSync(path.join(ROOT, 'resources', `thumb-${name}.png`), png(32, render(32, fn)))
}
console.log('icons written to', path.join(ROOT, 'resources'), 'and', path.join(ROOT, 'build'))
