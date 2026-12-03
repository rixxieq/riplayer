// Prints the CHANGELOG.md section of one version (used as the GitHub release notes).
//   node scripts/changelog.mjs 1.0.0 > notes.md
// Exits with an error when the version has no section, so a release can't go out without notes.
import { readFileSync } from 'node:fs'

const version = (process.argv[2] ?? '').replace(/^v/, '')
if (!version) {
  console.error('usage: node scripts/changelog.mjs <version>')
  process.exit(2)
}
const text = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const lines = text.split('\n')
const head = (l) => /^## \[([^\]]+)\]/.exec(l)?.[1]
const start = lines.findIndex((l) => head(l) === version)
if (start < 0) {
  console.error(`CHANGELOG.md has no section for ${version}`)
  process.exit(1)
}
let end = lines.findIndex((l, i) => i > start && head(l) !== undefined)
if (end < 0) end = lines.length
const body = lines.slice(start + 1, end).join('\n').trim()
if (!body) {
  console.error(`CHANGELOG.md section for ${version} is empty`)
  process.exit(1)
}
process.stdout.write(body + '\n')
