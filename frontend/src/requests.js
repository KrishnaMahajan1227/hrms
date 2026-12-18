import axios from 'axios';
import { apiBase } from './api';
import { createReadCache } from './readCache.mjs';

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('hr-data-changed') : null;
const reads = createReadCache({
  base: apiBase, transport: axios.getAdapter(axios.defaults.adapter),
  uri: config => axios.getUri(config),
  token: () => localStorage.getItem('token'),
  cancel: config => new axios.CanceledError('Read cancelled', config),
  changed: path => {
    if (path.startsWith('auth/')) return;
    channel?.postMessage('invalidate');
    if (/^(attendance|timesheets|projects|workplace|leaves)\//.test(path) || path==='leaves')
      window.dispatchEvent(new Event('inbox-update'));
  }
});
axios.defaults.adapter = reads.adapter;
export const resetReads = reads.reset;
channel?.addEventListener('message', () => reads.invalidate());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') reads.invalidate();
});
window.addEventListener('storage', event => {
  if (event.key === 'token' || event.key === null) {
    reads.reset();
    window.location.reload();
  }
});
window.addEventListener('pageshow', event => {
  if (event.persisted) window.location.reload();
});
