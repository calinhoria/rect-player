// Small things to remember between starts.
import { LocalStorage } from '@zos/storage'
let st = null
try { st = new LocalStorage() } catch (e) { console.log('rect: ' + e) }
export function recall(k, other) { try { const v = st.getItem(k); return v ? JSON.parse(v) : other } catch (e) { return other } }
export function remember(k, v) { try { st.setItem(k, JSON.stringify(v)) } catch (e) { console.log('rect: ' + e) } }
