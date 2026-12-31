// Files of the app on the watch. Firmwares take paths with or without data://, so both are tried.
import { O_CREAT, O_RDONLY, O_RDWR, O_TRUNC, closeSync, mkdirSync, openAssetsSync, openSync, readSync, readdirSync, rmSync, statSync, writeSync } from '@zos/fs'

const both = (p) => [p, 'data://' + p]

export function size(path) {
  for (const p of both(path)) {
    try { const s = statSync({ path: p }); if (s && s.size) return s.size } catch (e) {}
  }
  return 0
}

/** asset: the file is in the app package, otherwise in the app's data folder. */
export function open(path, asset) {
  let fd = -1
  if (asset) {
    try { fd = openAssetsSync({ path, flag: O_RDONLY }) } catch (e) {}
  } else {
    for (const p of both(path)) {
      try { fd = openSync({ path: p, flag: O_RDONLY }) } catch (e) { fd = -1 }
      if (fd >= 0) break
    }
  }
  if (!(fd >= 0)) return null // some firmwares return a number-like object: compare, do not check the type
  return {
    /** Read len bytes at pos into buffer (an ArrayBuffer), from its start. */
    read(buffer, pos, len) { readSync({ fd, buffer, options: { offset: 0, length: len, position: pos } }); return buffer },
    close() { try { closeSync({ fd }) } catch (e) {} },
  }
}

export function write(path, buffer, offset, length) {
  const fd = openSync({ path, flag: O_RDWR | O_CREAT | O_TRUNC })
  if (!(fd >= 0)) throw new Error('cannot write ' + path)
  try { if (writeSync({ fd, buffer, options: { offset, length } }) < length) throw new Error('storage full') } finally { closeSync({ fd }) }
}

/** Copy a part of an open file, in pieces: JavaScript has little memory on the watch. */
export function copyPart(file, pos, len, path) {
  const fd = openSync({ path, flag: O_RDWR | O_CREAT | O_TRUNC }), buf = new ArrayBuffer(16384)
  if (!(fd >= 0)) throw new Error('storage full')
  let whole = false
  try {
    while (len > 0) {
      const n = Math.min(len, 16384)
      file.read(buf, pos, n)
      const done = writeSync({ fd, buffer: buf, options: { offset: 0, length: n } })
      if (done < n) throw new Error('storage full')
      pos += n; len -= n
    }
    whole = true
  } finally {
    closeSync({ fd })
    if (!whole) remove(path)
  }
}

/** The same in small steps, so that a film can play meanwhile: step(bytes) says whether there is more. */
export function copier(file, pos, len, path) {
  let fd = openSync({ path, flag: O_RDWR | O_CREAT | O_TRUNC }), buf = null
  if (!(fd >= 0)) throw new Error('storage full')
  const end = (drop) => { if (fd >= 0) closeSync({ fd }); fd = -1; if (drop) remove(path) }
  return {
    get done() { return len <= 0 },
    step(bytes) {
      if (!buf || buf.byteLength < bytes) buf = new ArrayBuffer(bytes)
      const n = Math.min(len, bytes)
      file.read(buf, pos, n)
      if (writeSync({ fd, buffer: buf, options: { offset: 0, length: n } }) < n) { end(true); throw new Error('storage full') }
      pos += n; len -= n
      if (len <= 0) end()
      return len > 0
    },
    cancel() { if (len > 0) end(true) },
  }
}

export function remove(path) {
  for (const p of both(path)) { try { if (rmSync({ path: p }) === 0) return true } catch (e) {} }
  return false
}
export function mkdir(path) { try { mkdirSync({ path }) } catch (e) {} }
export function list(path) {
  for (const p of both(path)) { try { const r = readdirSync({ path: p }); if (r && r.length) return Array.from(r, String) } catch (e) {} }
  return []
}
