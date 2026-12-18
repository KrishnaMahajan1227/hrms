require('dotenv').config({ quiet: true });
const url = 'http://127.0.0.1:' + (process.env.PORT || 5000);
async function check() {
  const get = (path) => fetch(url + '/api' + path, { signal: AbortSignal.timeout(6500) });
  const health = await (await get('')).json().catch(() => ({}));
  if (health.release !== 'hr-suite-2026.12.17')
    throw new Error('Different API on ' + url + '. Stop the older process and restart this backend.');
  if (health.database !== 'connected') throw new Error('MongoDB is unavailable.');
  console.log('Matched release and database connection on ' + url);
  const paths = [
    '/auth/me',
    '/employees',
    '/employees/me/setup-options',
    '/employees/placement-options',
    '/org-structure/departments',
    '/projects',
    '/projects/roster',
    '/attendance',
    '/attendance/me/calendar',
    '/leaves/workspace',
    '/timesheets',
    '/leaves',
    '/workplace/bulletins',
    '/workplace/notifications',
    '/performance/me/goals',
    '/performance/manager/goals',
    '/performance/me/reviews',
    '/payroll/cycles',
    '/holidays',
    '/shifts',
    '/jobs',
    '/onboarding',
    '/candidates',
    '/offers',
    '/operations/cases',
    '/exits',
  ];
  for (const path of paths) {
    const res = await get(path);
    await res.arrayBuffer();
    if (res.status !== 401)
      throw new Error(
        'Unexpected response on ' + path + ' (' + res.status + '). Check your running backend.',
      );
  }
  console.log(paths.length + ' protected GET routes are mounted and require authentication.');
}
check().catch((e) => {
  console.error(
    e.name === 'Error'
      ? e.message
      : 'Cannot reach HR Suite on ' + url + '. Start the server in another terminal.',
  );
  process.exitCode = 1;
});
