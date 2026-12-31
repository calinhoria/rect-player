// Copies the drawing code and the built-in clips into the app and draws its icons. Runs before every build.
// Without videos: they come from the phone. To build clips/*.dcv in, for a test without a phone, name the watches
// (every install then sends them again, some 7 s a megabyte):
//   node tools/assets.mjs [bip-max balance-2 ...]
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { ICONS, icon, png, svg } from './icons.mjs'
const root = new URL('../', import.meta.url).pathname, clips = root + 'clips/', docs = root + '../../docs/icons/'
const targets = Object.keys(JSON.parse(readFileSync(root + 'app.json', 'utf8')).targets)
const wanted = process.argv.slice(2)
for (const t of wanted) if (!targets.includes(t)) throw new Error(`no watch ${t}; there are: ${targets.join(', ')}`)
copyFileSync(root + '../../packages/codec/dcv.js', root + 'lib/dcv.js')

const files = { 'icon.png': png(icon('app')), 'px.png': png({ n: 4, rects: [] }, 4) }
for (const n in ICONS) for (const on of [false, true]) for (const t of [false, true]) files[n + (on ? '_on' : '') + (t ? '_t' : '') + '.png'] = png(icon(n, on, t))
const built = wanted.length && existsSync(clips) ? readdirSync(clips).filter((f) => f.endsWith('.dcv')) : []
for (const t of targets) {
  const dir = root + 'assets/' + t + '/'
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true })
  for (const f in files) writeFileSync(dir + f, files[f])
  copyFileSync(root + 'glyphs.bin', dir + 'glyphs.bin')
  if (wanted.includes(t)) for (const f of built) copyFileSync(clips + f, dir + f)
}
// the same icons for the web page and the documentation
mkdirSync(docs, { recursive: true })
for (const n in ICONS) writeFileSync(docs + n + '.svg', svg(icon(n)))
writeFileSync(docs + 'app.svg', svg(icon('app'))); writeFileSync(docs + 'app.png', png(icon('app'), 528))
writeFileSync(root + '../studio/public/icon.svg', svg(icon('app')))
writeFileSync(root + 'lib/bundled.js', '// written by tools/assets.mjs\nexport const BUNDLED = ' + JSON.stringify(built) + `\nexport const BUILD = '${new Date().toTimeString().slice(0, 8)}'\n`)
console.log(`assets ready for ${targets.length} watches, built-in clips: ${built.join(', ') || 'none'}`)
