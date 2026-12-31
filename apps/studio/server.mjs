#!/usr/bin/env node
/**
 * Rect Studio: the computer's part. A page (made for the phone) to upload videos, a queue that converts them, and the
 * finished clips for the Zepp app to fetch. Everything sits behind a random key in the address, so others on the same
 * Wi-Fi cannot use it by guessing the port.
 *
 *   node server.mjs [--port 8787] [--library folder]
 */
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { extname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import { parseArgs } from 'node:util'
import { ABOUT, encodeFile } from '../../packages/encoder/src/index.js'

const { values: o } = parseArgs({ options: { port: { type: 'string', default: '8787' }, library: { type: 'string', default: new URL('./library', import.meta.url).pathname } } })
const LIB = o.library, MAX = 4 * 2 ** 30
mkdirSync(LIB, { recursive: true })
const INDEX = join(LIB, 'index.json')
const db = existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, 'utf8')) : { key: randomBytes(4).toString('hex'), clips: [] }
const save = () => { writeFileSync(INDEX + '.part', JSON.stringify(db, null, 1)); renameSync(INDEX + '.part', INDEX) }
save()
const source = (c) => join(LIB, c.id + c.ext), clip = (c) => join(LIB, c.id + '.dcv')

let running = false
async function work() {
  if (running) return
  running = true
  for (let c; (c = db.clips.find((q) => q.state === 'waiting'));) {
    c.state = 'converting'; c.step = 0
    save()
    try {
      const r = await encodeFile(source(c), { title: c.title, log: (p) => { c.step = p } })
      writeFileSync(clip(c), r.file)
      Object.assign(c, { state: 'ready', bytes: r.file.length, length: r.stats.frames / r.stats.fps, fps: r.stats.fps })
    } catch (e) { c.state = 'failed'; c.error = String(e.message || e).slice(0, 300); console.error(c.title + ': ' + c.error) }
    rmSync(source(c), { force: true })
    if (db.clips.includes(c)) save(); else rmSync(clip(c), { force: true }) // deleted meanwhile
  }
  running = false
}
for (const c of db.clips) if (c.state === 'converting') c.state = existsSync(source(c)) ? 'waiting' : 'failed'
work()

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' }
const FILES = { '/': 'public/index.html', '/icon.svg': 'public/icon.svg', '/dcv.js': '../../packages/codec/dcv.js' }
const json = (res, code, d) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(d)) }

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x'), root = '/' + db.key
    if (url.pathname === root) { res.writeHead(301, { location: root + '/' + url.search }); return res.end() }
    if (!url.pathname.startsWith(root + '/')) { res.writeHead(404); return res.end('Not found. Open the full address Rect Studio printed.') }
    const path = url.pathname.slice(root.length), m = /^\/api\/clips\/([a-z0-9]+)(\/file)?$/.exec(path)
    if (req.method === 'GET' && FILES[path]) {
      res.writeHead(200, { 'content-type': TYPES[extname(FILES[path])], 'cache-control': 'no-cache' })
      return res.end(readFileSync(new URL(FILES[path], import.meta.url)))
    }
    if (req.method === 'GET' && path === '/api/clips') {
      return json(res, 200, {
        clips: db.clips.map(({ ext, ...c }) => c),
        about: ABOUT,
      })
    }
    if (req.method === 'POST' && path === '/api/clips') {
      const q = url.searchParams, name = (q.get('name') || 'video').slice(0, 200)
      const ext = /^\.[a-z0-9]{1,5}$/i.test(extname(name)) ? extname(name).toLowerCase() : '.video'
      const c = { id: Date.now().toString(36) + randomBytes(2).toString('hex'), title: name.replace(/\.[^.]*$/, ''), ext, state: 'waiting' }
      let n = 0
      const cap = new Transform({ transform(d, _, cb) { n += d.length; cb(n > MAX ? new Error('the file is larger than 4 GB') : null, d) } })
      try { await pipeline(req, cap, createWriteStream(source(c))) } catch (e) { rmSync(source(c), { force: true }); return json(res, 400, { error: String(e.message) }) }
      db.clips.unshift(c)
      save()
      work()
      return json(res, 200, { id: c.id })
    }
    const c = m && db.clips.find((q) => q.id === m[1])
    if (!c) return json(res, 404, { error: 'not found' })
    if (req.method === 'GET' && m[2] && c.state === 'ready') {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': statSync(clip(c)).size })
      return createReadStream(clip(c)).pipe(res)
    }
    if (req.method === 'DELETE' && !m[2]) {
      db.clips = db.clips.filter((q) => q !== c)
      save()
      if (c.state !== 'converting') { rmSync(clip(c), { force: true }); rmSync(source(c), { force: true }) }
      return json(res, 200, { ok: 1 })
    }
    json(res, 404, { error: 'not found' })
  } catch (e) { console.error(e); if (!res.headersSent) json(res, 500, { error: 'server error' }); else res.destroy() }
})
server.requestTimeout = 0
server.listen(+o.port, () => {
  const ips = Object.values(networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address)
  console.log('Rect Studio is running. Open this address on the phone, and type it in the Zepp app under Rect Player, Settings:\n')
  for (const ip of ips.length ? ips : ['localhost']) console.log(`  http://${ip}:${o.port}/${db.key}`)
  console.log(`\nOn this computer: http://localhost:${o.port}/${db.key}`)
})
