// Local development, the packaged app and Vercel Services all use same-origin /api.
// The Vercel build explicitly clears VITE_API_URL; internal bindings are not browser URLs.
// A separate hosted backend can explicitly opt in with an absolute HTTPS URL.
function deploymentApi(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return '';
    return url.href.replace(/\/+$/, '').replace(/\/api$/, '');
  } catch {
    return '';
  }
}

export const apiBase = import.meta.env.DEV ? '' : deploymentApi(import.meta.env.VITE_API_URL);

// Confirm the proxy reached the matching server before sending credentials.
export async function checkApi(signal) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 12000);
  const failure = (message) => Object.assign(new Error(message), { configuration: true });
  let response, info;
  try {
    response = await fetch(apiBase + '/api', { cache: 'no-store', signal: controller.signal });
    info = await response.json().catch(() => null);
  } catch {
    throw failure('Cannot reach HR Suite. Start the backend and check the API connection.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
  if (response.status >= 500)
    throw failure('The HR server is unavailable. Check the backend process and its MongoDB connection.');

  if (info?.release !== 'hr-suite-2026.12.17')
    throw failure(
      'The frontend reached a different server. Stop the old backend, start the matching HR Suite backend and check the proxy port.',
    );
  if (info.database !== 'connected')
    throw failure('The HR server lost its database connection. Reconnect MongoDB, then retry.');
}
