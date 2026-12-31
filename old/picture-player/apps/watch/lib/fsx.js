// Files of the app on the watch. Firmwares take paths with or without data://, so both are tried.
import { O_CREAT, O_RDONLY, O_RDWR, O_TRUNC, closeSync, mkdirSync, openAssetsSync, openSync, readSync, readdirSync, renameSync, rmSync, statSync, writeSync } from '@zos/fs'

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

/** over: the file is there and has this length already, so its place in the storage is used again. */
export function write(path, buffer, offset, length, over) {
  const fd = openSync({ path, flag: over ? O_RDWR : O_RDWR | O_CREAT | O_TRUNC })
  if (!(fd >= 0)) throw new Error('cannot write ' + path)
  try {
    const n = writeSync({ fd, buffer, options: { offset, length } })
    if (n >= 0 && n < length) throw new Error('storage full')
    if (n < 0) throw new Error('storage full')
  } finally { closeSync({ fd }) }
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

export function rename(from, to) {
  try { if (renameSync({ oldPath: from, newPath: to }) === 0) return true } catch (e) {}
  try { return renameSync({ oldPath: 'data://' + from, newPath: 'data://' + to }) === 0 } catch (e) { return false }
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
