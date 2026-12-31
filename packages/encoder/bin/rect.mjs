#!/usr/bin/env node
// rect video.mp4 [more files] [--out folder] [--start s] [--sec s] [--title t] [--fps f]
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { ABOUT, encodeFile } from '../src/index.js'

const { values: o, positionals } = parseArgs({ allowPositionals: true, options: Object.fromEntries(['out', 'start', 'sec', 'title', 'fps'].map((k) => [k, { type: 'string' }])) })
if (!positionals.length) {
  console.log('rect <video files> [--out .] [--start 0] [--sec 0] [--title text]\n')
  console.log(ABOUT)
  process.exit(1)
}
mkdirSync(o.out || '.', { recursive: true })
for (const f of positionals) {
  const name = basename(f, extname(f)), t = Date.now()
  const r = await encodeFile(f, { ...o, title: o.title || name, start: +o.start || 0, sec: +o.sec || 0, fps: +o.fps || 0, log: (p) => { if (process.stdout.isTTY) process.stdout.write(`\r  ${Math.round(p * 100)}%  `) } })
  const out = join(o.out || '.', name + '.dcv'), s = r.stats, len = s.frames / s.fps
  writeFileSync(out, r.file)
  console.log(`${process.stdout.isTTY ? '\r' : ''}${out}: ${len.toFixed(1)} s at ${s.fps} fps, ${(r.file.length / 1048576).toFixed(2)} MB (${(r.file.length / 1048576 / len * 60).toFixed(2)} MB/min), ${s.scenes} scenes, made in ${((Date.now() - t) / 1000).toFixed(0)} s`)
}
