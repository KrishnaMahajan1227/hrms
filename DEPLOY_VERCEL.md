# HRMS — single Vercel project with two services

**Patch: vercel-db-fix-2** — see [TROUBLESHOOT_VERCEL.md](TROUBLESHOOT_VERCEL.md) for health checks and startup diagnostics.

Repository provided by the owner: https://github.com/KrishnaMahajan1227/hrms.git

Production branch: NOT verified. Check Vercel Project Settings → Git / Production Branch before pushing. No Git push or live deployment was performed.

## Deploy

1. Back up your existing repo and database. Extract the ZIP into a clean folder or merge the source changes into your existing repository root (keep its `.git` directory). The root must contain `vercel.json`, `backend/` and `frontend/`.
2. Use Node.js 22.x (22.20+ recommended locally). Commit the source files and lockfiles, not `.env`, `dist`, `node_modules`, or old uploads. Push to the verified production branch (or a preview branch first).
3. In Vercel, import/select the existing Git repository as ONE project, with Root Directory `.` (repository root). Use Services from `vercel.json`. Remove stale project-level build, install, output and framework overrides if they conflict. Services is a beta feature; use an account/CLI that supports it.
4. Project Settings → Environment Variables: set the required values below in the relevant environments. Keep preview deployments on a separate test database whenever possible. Redeploy after changing variables.
5. After deployment, open `/api`, `/`, and a valid React Router page (for example `/login`); refresh the page. Test login, attendance, payroll and role permissions with a test account. An unknown `/api/...` should return API JSON 404, not the SPA. Confirm that the scheduled endpoint rejects unauthenticated requests and that the production scheduled run succeeds in logs. Do not manually trigger it against production just to test.

## Environment variables

| Name | Requirement |
| --- | --- |
| MONGO_URI | Required (or MONGODB_URI, with MONGO_URI taking precedence). Existing MongoDB Atlas/replica-set or sharded cluster URI including the correct database name. Must be reachable from Vercel and permit transactions/index initialization. Do not use localhost. |
| JWT_SECRET | Required. Reuse your existing secret (at least 32 characters) if continuing with the same deployment. Never expose to frontend. |
| CRON_SECRET | Required for automatic attendance on Vercel. Set a new random secret (32+ characters recommended); Vercel sends it as Bearer authorization. |
| SUPERADMIN_INITIAL_PASSWORD | Only for first bootstrap of an empty database; remove after successful setup. Existing users should not need it. |
| PUBLIC_TENANT_ID | Optional public careers page default tenant. |
| VITE_TENANT_ID | Optional browser-visible careers fallback, not a secret. |
| CORS_ORIGINS | Normally unset for this same-origin deployment. Only for approved separate origins. |
| VITE_API_URL | Leave unset/remove old value. The Vercel build clears it so browser calls use the same-origin `/api`. |

The source archive deliberately excludes real `.env` files and uploaded data. Copy settings privately from your original local environment or Vercel settings. If any real credential was committed or shared outside authorized storage, rotate it. No need to set PORT or an internal service URL in Vercel.

## Routing and bindings

- `backend`: Express, entrypoint `backend/server.js`; `/api` and `/api/*` route here with the original path preserved. API authentication and tenant authorization are unchanged. The API is public in network terms, not unauthenticated.
- `frontend`: Vite, public `/` and non-API routes. Service-scoped SPA fallback supports React Router refreshes; existing browser security headers are retained.
- No private service and no runtime server-to-server calls were found in the active code. The Vite SPA calls the public same-origin backend from the browser. Internal Vercel service bindings only resolve in runtime functions, not static browser code, so none are declared. External MongoDB is not a Vercel service binding.

## Serverless changes

- The Express app is exported without opening a listener or an in-memory scheduler on Vercel. MongoDB is initialized lazily and the initialization promise is reused per function instance; failures return HTTP 503 and can retry. Existing replica-set and unique-index checks remain. Index creation is explicitly retried on initialization failures, and disconnected instances can reinitialize. The backend function has a 60-second duration setting.
- Hosted attendance schedule: `0 19 * * *` UTC = 00:30 IST next day, processing the previous Indian calendar day. This intentionally avoids marking the new day if the scheduler is delayed across midnight. The local Node server still runs at 23:59 IST. Legacy Vercel Cron configuration is used; verify availability in the project and scheduler logs. Hobby timing is not minute-precise. Large employee sets may require batching or higher function duration; no load test was possible.
- Windows launchers use `start.cjs`, which builds from source. For local use restore `backend/.env` privately and run `node start.cjs` (or `START-HR.cmd`). The old compiled build and legacy uploaded files are not included.
- Existing unused Cloudinary/email helper modules refer to dependencies not in the package manifest; no active route importing those helpers was found. They are unchanged; this deployment does not activate those features.

## Validation performed

Source syntax checks, JSON/lockfile consistency checks, archive verification, isolated attendance calendar tests, and six new dependency-free database startup/diagnostic tests. Dependency installation could not complete (npm registry unavailable in this environment and cache incomplete), so full Vite build, Express integration tests, MongoDB connectivity and Vercel deploy were not verified. Run `npm ci` in both services, `npm run build` in frontend, and `npm test` in backend. Full database workflows require a separate replica-set `TEST_MONGO_URI`. Use current Vercel CLI `vercel dev` from root to verify service routing before production.

References: https://vercel.com/docs/services ; https://vercel.com/docs/services/config-reference ; https://vercel.com/kb/guide/vercel-services ; https://vercel.com/kb/guide/ship-a-express-app-on-vercel
