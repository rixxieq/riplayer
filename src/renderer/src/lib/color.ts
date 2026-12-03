export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  let h = 0
  let s = 0
  const l = (max + min) / 2
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h /= 6
  }
  return [h * 360, s, l]
}

export function hslToHex(h: number, s: number, l: number): string {
  const f = (n: number): string => {
    const k = (n + h / 30) % 12
    const a = s * Math.min(l, 1 - l)
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`
}

/** turns an arbitrary cover color into a readable accent on a dark UI */
export function toAccent(hex: string | null | undefined, fallback = '#8b5cf6'): string {
  if (!hex) return fallback
  const [h, s, l] = rgbToHsl(...hexToRgb(hex))
  if (s < 0.12) return hslToHex(h, 0.08, 0.78) // greyscale artwork -> soft silver accent
  return hslToHex(h, Math.max(0.55, Math.min(0.9, s)), Math.max(0.6, Math.min(0.7, l + 0.1)))
}

/** a deep, desaturated tint for hero backgrounds */
export function toTint(hex: string | null | undefined): string {
  if (!hex) return '#2a2140'
  const [h, s, l] = rgbToHsl(...hexToRgb(hex))
  return hslToHex(h, Math.min(0.6, s), Math.max(0.18, Math.min(0.32, l * 0.6)))
}

export function rgbString(hex: string): string {
  return hexToRgb(hex).join(' ')
}
