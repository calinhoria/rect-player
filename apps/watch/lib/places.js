// Where every video was left: a file of 4 bytes for each, so that nothing else can overwrite it.
import * as fsx from './fsx'

const DIR = 'at', END = 5 // seconds; so close to the end a video counts as seen
const file = (id) => DIR + '/' + id
export function placeOf(id) {
  if (fsx.size(file(id)) !== 4) return 0
  const f = fsx.open(file(id), false)
  if (!f) return 0
  try { return new Float32Array(f.read(new ArrayBuffer(4), 0, 4))[0] || 0 } catch (e) { return 0 } finally { f.close() }
}
export function forgetPlace(id) { if (fsx.size(file(id))) fsx.remove(file(id)) }
/** At the start and at the end there is nothing to remember: the video starts anew. */
export function keepPlace(id, sec, length) {
  if (!(sec >= 1 && sec < length - END)) return forgetPlace(id)
  try { fsx.mkdir(DIR); fsx.write(file(id), new Float32Array([sec]).buffer, 0, 4) } catch (e) { console.log('rect: place not kept: ' + e) }
}
