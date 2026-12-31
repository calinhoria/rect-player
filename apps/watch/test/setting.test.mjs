// The settings page in the Zepp app: its web view only lets intent: links out.
import { test } from 'node:test'
import assert from 'node:assert/strict'
let page
globalThis.AppSettingsPage = (p) => { page = p }
const links = [], texts = []
globalThis.View = (p, c) => { for (const x of c) if (typeof x === 'string') texts.push(x) }
globalThis.Link = (p) => { links.push(p.source) }
await import('../setting/index.js')
test('both buttons leave the Zepp app, and the address can be read', () => {
  page.build({ settingsStorage: { getItem: () => 'Sent' } })
  assert.equal(links.length, 2)
  for (const l of links) assert.match(l, /^intent:\/\/[^#]+#Intent;scheme=(https|rectplayer);.*end$/)
  assert.ok(links[0].includes('//github.com/calinhoria/rect-player/releases/latest/download/rect-player.apk#'))
  assert.ok(texts.some((t) => t.includes('github.com/calinhoria/rect-player/releases/latest'))); assert.ok(texts.includes('Sent'))
})
