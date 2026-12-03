export interface LyricLine {
  time: number
  text: string
}

export function parseLrc(src: string): LyricLine[] {
  const lines: LyricLine[] = []
  let offset = 0
  for (const raw of src.split(/\r?\n/)) {
    const off = /^\[offset:\s*([+-]?\d+)\]/i.exec(raw)
    if (off) {
      offset = parseInt(off[1], 10) / 1000
      continue
    }
    const stamps: number[] = []
    let rest = raw
    let m: RegExpExecArray | null
    const re = /^\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/
    while ((m = re.exec(rest))) {
      stamps.push(parseInt(m[1], 10) * 60 + parseFloat(m[2].replace(':', '.')))
      rest = rest.slice(m[0].length)
    }
    if (!stamps.length) continue
    const text = rest.replace(/<\d{1,2}:\d{2}(?:\.\d+)?>/g, '').trim()
    for (const s of stamps) lines.push({ time: Math.max(0, s - offset), text })
  }
  return lines.sort((a, b) => a.time - b.time)
}

export function activeLine(lines: LyricLine[], t: number): number {
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].time <= t + 0.15) {
      ans = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return ans
}
