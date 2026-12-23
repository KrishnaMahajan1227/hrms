> **Megvica setup** · Open [START-HERE.html](START-HERE.html) locally. Deploy both services. As the designated manager or admin, open Projects & tasks → Megvica setup and review the preview. Use Update assignments for existing V6 imports. Import once is for first setup only.

# HR Suite on Vercel

For the current deployment, follow [PERFORMANCE.md](PERFORMANCE.md). Keep the same project, production branch and two services. Check [startup diagnostics](TROUBLESHOOT_VERCEL.md) if readiness fails.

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

## Server startup

The backend reuses the in-flight database connection and successful schema setup. The existing attendance schedule and routing in `vercel.json` are unchanged. Local startup uses `node start.cjs`. For test results, see [PERFORMANCE.md](PERFORMANCE.md).
