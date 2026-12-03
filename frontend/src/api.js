// Local development and the packaged app both serve /api through the page origin.
// A separate hosted backend can explicitly opt in with an absolute HTTPS URL.
function deploymentApi(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || ['localhost','127.0.0.1','[::1]'].includes(url.hostname) ||
        url.username || url.password || url.search || url.hash) return '';
    return url.href.replace(/\/+$/, '');
  } catch { return ''; }
}

export const apiBase = deploymentApi(import.meta.env.VITE_API_URL);
