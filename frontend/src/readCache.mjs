// Short-lived, per-tab reuse of successful JSON reads. No API results are
// written to web storage or shared with another account. Axios parses each
// copy of the raw response independently, even for simultaneous consumers.
export function createReadCache({ transport, uri, base, token, cancel, now = Date.now, changed }) {
  let generation = 0, writes = 0, owner;
  const recent = new Map(), pending = new Map();
  function invalidate() {
    generation++;
    recent.clear();
    pending.clear();
  }
  function reset() {
    owner = null;
    invalidate();
  }
  function subscribe(entry, config) {
    const { signal } = config;
    return new Promise((resolve, reject) => {
      entry.readers++;
      let done = false;
      function finish() {
        if (done) return false;
        done = true;
        signal?.removeEventListener('abort', abort);
        entry.readers--;
        return true;
      }
      function abort() {
        if (!finish()) return;
        reject(cancel(config));
        // A new effect can replace a reader during the same turn.
        queueMicrotask(() => {
          if (!entry.readers && !entry.settled) entry.controller.abort();
        });
      }
      signal?.addEventListener('abort', abort, {once:true});
      if (signal?.aborted) abort();
      entry.promise.then(
        result => {
          if (!finish()) return;
          if (entry.owner !== token()) reject(cancel(config));
          else resolve({ ...result, config });
        },
        error => { if (finish()) reject(error); }
      );
    });
  }

  async function adapter(config) {
    const url = uri(config);
    const prefix = base + '/api/';
    if (!url.startsWith(prefix)) return transport(config);
    const path = url.slice(prefix.length).split('?')[0];
    if (config.method !== 'get') {
      writes++;
      invalidate();
      try {
        const response = await transport(config);
        changed?.(path);
        return response;
      } finally {
        writes--;
        invalidate();
      }
    }
    const current = token();
    if (owner !== current) { invalidate(); owner = current; }
    if (!current || config.headers?.Authorization !== 'Bearer ' + current ||
        config.responseType || config.cancelToken || /^(auth|platform|public|payroll)(\/|$)/.test(path))
      return transport(config);

    const time = now();
    for (const [key, item] of recent) if (item.until <= time) recent.delete(key);
    const hit = recent.get(url);
    if (hit && !config.fresh && !writes) return {...hit.response, config};
    let entry = pending.get(url);
    if (!entry || entry.controller.signal.aborted) {
      const version = generation;
      entry = {controller:new AbortController(), readers:0, owner:current};
      pending.set(url, entry);
      entry.promise = (async () => {
        try {
          const response = await transport({...config, signal:entry.controller.signal});
          if (!writes && version === generation && current === token() && !entry.controller.signal.aborted &&
              response.status === 200 && typeof response.data === 'string' &&
              response.data.length < 400000 && /application\/json/i.test(response.headers?.['content-type'])) {
            const ttl = /^(org-structure\/|holidays$|employees\/placement-options$)/.test(path) ? 20000 : 8000;
            if (recent.size >= 24) recent.delete(recent.keys().next().value);
            const {status, statusText, data, headers} = response;
            recent.set(url, {until:now()+ttl, response:{status,statusText,data,headers}});
          }
          return response;
        } catch (error) {
          if ([401,403].includes(error.response?.status)) invalidate();
          throw error;
        } finally {
          entry.settled = true;
          if (pending.get(url) === entry) pending.delete(url);
        }
      })();
    }
    return subscribe(entry, config);
  }
  return {adapter, invalidate, reset};
}
