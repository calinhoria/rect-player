#!/usr/bin/env node
/**
 * YouTube videos and playlists -> clips for the watch.
 *
 *   node youtube.mjs <link> [more links] [--out clips]
 *                    [--playlist] [--max 20] [--sec 0]
 *
 * A playlist link converts every video in it. A link to one video inside a playlist converts only that video, unless
 * --playlist is given. Finished videos are skipped the next time; one that fails does not stop the rest.
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { encodeFile } from '../src/index.js'
import { tempFolder } from '../src/source.js'

const str = { type: 'string' }
const { values: o, positionals: links } = parseArgs({ allowPositionals: true, options: { out: { ...str, default: 'clips' }, playlist: { type: 'boolean' }, max: str, sec: str } })
if (!links.length) {
  console.log(`usage: node youtube.mjs <video or playlist link> [--out clips] [--playlist] [--max n] [--sec n]`)
  process.exit(1)
}
if (spawnSync('yt-dlp', ['--version']).error) { console.error('yt-dlp is not installed. On a Mac: brew install yt-dlp'); process.exit(1) }

/** The videos behind a link, without downloading anything. */
function videos(link) {
  const r = spawnSync('yt-dlp', ['--flat-playlist', o.playlist ? '--yes-playlist' : '--no-playlist', ...(o.max ? ['--playlist-end', o.max] : []), '-J', '--no-warnings', '--', link], { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.status) throw new Error(r.stderr.trim().split('\n').pop())
  const j = JSON.parse(r.stdout)
  return (j.entries || [j]).filter(Boolean).map((e) => ({ id: e.id, title: e.title || e.id, url: e.webpage_url || e.url || link }))
}

/** 480 lines are plenty for pictures of 65000 pixels. */
function download(url, dir) {
  return new Promise((ok, no) => {
    const p = spawn('yt-dlp', ['-f', 'bv*[height<=480]+ba/b[height<=480]/bv*+ba/b', '--no-playlist', '--no-warnings', '--newline', '--progress', '-q', '-o', join(dir, 'v.%(ext)s'), '--', url], { stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    p.stdout.on('data', (d) => { const m = /([\d.]+)%/.exec(d); if (m && process.stdout.isTTY) process.stdout.write(`\r  downloading ${m[1]}%   `) })
    p.stderr.on('data', (d) => { err += d })
    p.on('error', no)
    p.on('close', (c) => {
      const f = readdirSync(dir).filter((x) => !x.endsWith('.part'))
      if (c || !f.length) no(new Error(err.trim().split('\n').pop() || 'download failed')); else ok(join(dir, f[0]))
    })
  })
}

mkdirSync(o.out, { recursive: true })
let made = 0, skipped = 0, bytes = 0
const failed = []
for (const link of links) {
  let list
  try { list = videos(link) } catch (e) { failed.push(`${link}: ${e.message}`); console.error(`${link}\n  ${e.message}`); continue }
  for (const [i, v] of list.entries()) {
    const tag = ` [${v.id}].dcv`
    console.log(`${list.length > 1 ? `${i + 1}/${list.length} ` : ''}${v.title}`)
    if (readdirSync(o.out).some((f) => f.endsWith(tag))) { skipped++; console.log('  already converted'); continue }
    const { dir, close } = tempFolder(), t = Date.now()
    try {
      const src = await download(v.url, dir)
      if (process.stdout.isTTY) process.stdout.write('\r  converting...          ')
      const r = await encodeFile(src, { title: v.title, sec: +o.sec || 0 })
      const name = v.title.replace(/[\/\\:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) + tag, out = join(o.out, name)
      writeFileSync(out + '.part', r.file) // a stopped run never leaves a half file that looks finished
      renameSync(out + '.part', out)
      made++; bytes += r.file.length
      const len = r.stats.frames / r.stats.fps
      console.log(`${process.stdout.isTTY ? '\r' : ''}  ${out}: ${Math.floor(len / 60)}:${String(Math.floor(len % 60)).padStart(2, '0')}, ${r.stats.fps} fps, ${(r.file.length / 1048576).toFixed(1)} MB, ${((Date.now() - t) / 1000).toFixed(0)} s`)
    } catch (e) {
      failed.push(`${v.title}: ${e.message}`)
      console.error(`  failed: ${e.message}`)
    } finally { close() }
  }
}
console.log(`\n${made} converted (${(bytes / 1048576).toFixed(1)} MB), ${skipped} already there, ${failed.length} failed`)
for (const f of failed) console.log('  ' + f)
process.exit(failed.length ? 1 : 0)
