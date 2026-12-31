// Writes the watches of tools/devices.json into app.json: node tools/targets.mjs
// They are the ones with Zepp OS API 3.6 or newer, from https://docs.zepp.com/docs/reference/related-resources/device-list/
import { readFileSync, writeFileSync } from 'node:fs'
const at = (f) => new URL(f, import.meta.url), app = JSON.parse(readFileSync(at('../app.json'), 'utf8'))
const module = { page: { pages: ['page/index', 'page/player'] }, 'app-side': { path: 'app-side/index' }, setting: { path: 'setting/index' } }
app.targets = Object.fromEntries(JSON.parse(readFileSync(at('devices.json'), 'utf8')).map((d) => [d.target, {
  module, designWidth: d.w, platforms: d.sources.map((deviceSource) => ({ name: d.target, st: d.shape, sr: 'w' + d.w, dw: d.w, deviceSource })),
}]))
writeFileSync(at('../app.json'), JSON.stringify(app, null, 2) + '\n')
