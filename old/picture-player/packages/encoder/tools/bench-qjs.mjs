// Decoder speed in QuickJS, the kind of engine the watch runs: qjs --std tools/bench-qjs.mjs clip.dcv
import * as std from 'std'
import { parseHeader, headerSize, createDecoder } from '../../codec/dcv.js'
const f = std.open(scriptArgs[1], 'rb')
f.seek(0, std.SEEK_END)
const size = f.tell(), buf = new ArrayBuffer(size + (size & 1))
f.seek(0, std.SEEK_SET); f.read(buf, 0, size); f.close()
let t = Date.now()
const v = parseHeader(buf.slice(0, headerSize(new Uint8Array(buf))))
const th = Date.now() - t, W = new Uint16Array(buf), out = []
for (const turned of [false, true]) {
  const dec = createDecoder(v, true, turned)
  let best = 1e9
  for (let k = 0; k < 5; k++) {
    t = Date.now()
    for (let i = 0; i < v.n; i++) dec.decode(W, v.offs[i] >> 1)
    best = Math.min(best, Date.now() - t)
  }
  out.push((best / v.n).toFixed(3))
}
print(`${scriptArgs[1].split('/').pop()}: header ${th} ms, ${out[0]} ms/frame, turned ${out[1]}`)
