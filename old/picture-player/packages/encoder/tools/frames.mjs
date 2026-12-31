// Decoded pictures exactly as the watch writes them: node tools/frames.mjs clip.dcv outdir frame [frame...]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { parseHeader, headerSize, createDecoder } from '../../codec/dcv.js'
const [, , clip, out, ...want] = process.argv, d = readFileSync(clip), buf = d.buffer.slice(d.byteOffset, d.byteOffset + d.length)
const v = parseHeader(buf.slice(0, headerSize(new Uint8Array(buf)))), dec = createDecoder(v), W = new Uint16Array(buf.slice(0, buf.byteLength & ~1))
mkdirSync(out, { recursive: true })
const set = new Set((want.length ? want.map(Number) : [0]).map((f) => Math.min(f, v.n - 1)))
for (let f = 0; f < v.n; f++) { dec.decode(W, v.offs[f] >> 1); if (set.has(f)) writeFileSync(`${out}/f${String(f).padStart(5, '0')}.png`, dec.bytes.subarray(dec.fileAt, dec.fileAt + dec.fileLen)) }
