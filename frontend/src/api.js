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

export const apiBase = import.meta.env?.DEV ? '' : deploymentApi(import.meta.env?.VITE_API_URL);

// Never trust an HTML fallback or another service as the HR API.
const startupErrors = {
  MONGO_URI_MISSING: 'MongoDB is not configured. Set MONGO_URI (or MONGODB_URI) in the backend environment and redeploy.',
  MONGO_URI_INVALID: 'MongoDB connection string is invalid. Check the backend environment.',
  MONGO_URI_LOCAL: 'The live backend cannot connect to localhost. Configure the MongoDB Atlas connection string.',
  JWT_SECRET_INVALID: 'Server authentication configuration is invalid. Set JWT_SECRET (at least 32 characters) and redeploy.',
  MONGO_AUTH_FAILED: 'MongoDB rejected the database credentials. Check the Atlas database user.',
  MONGO_UNREACHABLE: 'MongoDB is unreachable. Check Atlas network access, cluster status and the connection string.',
  MONGO_REPLICA_REQUIRED: 'MongoDB must be an Atlas cluster or a replica set to support HR transactions.',
  MONGO_INDEX_CONFLICT: 'MongoDB indexes conflict with existing records. Ask the administrator to check database indexes.',
  MONGO_PERMISSION_DENIED: 'The MongoDB database user lacks required permissions.',
  MONGO_INITIALIZATION_FAILED: 'Database initialization failed. Check backend runtime logs.',
  PLATFORM_INITIALIZATION_FAILED: 'Company or platform initialization failed. Check backend runtime logs.',
};
export function apiStartupMessage(status, info) {
  if (info?.release === 'hr-suite-2026.12.17' && Object.hasOwn(startupErrors, info.code)) {
    return `${startupErrors[info.code]} (${info.code})`;
  }
  if (status === 504) return 'The HR backend timed out during startup. Retry, then check Vercel runtime logs.';
  if (status >= 500) return 'The HR backend function failed. Check Vercel runtime logs and /api/health.';
  if (info?.release !== 'hr-suite-2026.12.17') return 'The HR API did not respond correctly. Check the Vercel backend service and /api routing.';
  if (status < 200 || status >= 300 || info.database !== 'connected') return 'The HR server is not ready. Check /api/ready and retry.';
  return '';
}
export async function checkApi(signal) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  // The first serverless request may need to connect and initialize indexes.
  const timer = setTimeout(cancel, 60000);
  const failure = message => Object.assign(new Error(message), { configuration: true });
  let response, info;
  try {
    response = await fetch(apiBase + '/api', { cache: 'no-store', signal: controller.signal });
    info = await response.json().catch(() => null);
  } catch {
    throw failure(controller.signal.aborted ? 'The HR connection was interrupted or timed out. Retry and check /api/ready.' : 'Cannot reach the HR backend. Check /api/health and the deployment.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
  const message = apiStartupMessage(response.status, info);
  if (message) throw failure(message);
}
