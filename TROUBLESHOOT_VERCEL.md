# HRMS Vercel database startup fix (vercel-db-fix-2)

## Redeploy

1. Merge this archive into the existing repository root, preserving `.git`. Commit all updated files and push to the production branch configured in Vercel. Retain the two-service configuration; the Vercel root directory must be the repository root.
2. In Vercel Project Settings → Environment Variables, ensure the **Production** environment includes `MONGO_URI` (or `MONGODB_URI`, used only if `MONGO_URI` is empty) and `JWT_SECRET` (at least 32 characters). Use your existing Atlas URI including the existing database name and your existing signing secret. Do not use the local URI in `.env.example`. Do not commit credentials or expose them to the Vite frontend. `CRON_SECRET` remains required for attendance scheduling. Remove an obsolete `SUPERADMIN_INITIAL_PASSWORD` after initial setup; do not reset an existing account just to fix connectivity.
3. In MongoDB Atlas, confirm the cluster is active, the database user has the required read/write and index-management permissions, and the project's IP access list permits the Vercel backend's outbound connections. Use a supported secure connectivity/static egress arrangement where available. Keep the database name and existing data intact.
4. Redeploy after environment changes, preferably with a fresh build. Verify that the new deployment is actually assigned to the production domain.

## Check endpoints in the live browser

- `/api/health`: returns HTTP 200 and `{"status":"running","release":"hr-suite-2026.12.17","patch":"vercel-db-fix-2"}` without needing MongoDB. A 404, HTML, or a function error suggests service routing, build or entrypoint trouble; inspect runtime logs.
- `/api/ready` (also `/api`): HTTP 200 with `database: "connected"` means database initialization completed. HTTP 503 includes a safe diagnostic `code`. These endpoints never expose credentials or raw database errors.
- `/login`: test sign-in only after readiness passes. The frontend now allows a longer cold start and differentiates errors instead of displaying the same generic message.

| Code | What to verify |
|---|---|
| MONGO_URI_MISSING / MONGO_URI_INVALID / MONGO_URI_LOCAL | Correct Atlas URI in the Vercel Production environment, not a local MongoDB server. |
| JWT_SECRET_INVALID | Existing signing secret, at least 32 characters. |
| MONGO_AUTH_FAILED | Atlas database user/password and URI encoding. |
| MONGO_UNREACHABLE | Atlas network access, cluster status, DNS or connection details. |
| MONGO_REPLICA_REQUIRED | Transaction-capable replica set or sharded cluster. |
| MONGO_PERMISSION_DENIED | Database user's permissions. |
| MONGO_INDEX_CONFLICT | Inspect duplicate records or conflicting indexes; back up before migration. Do not blindly delete records or indexes. |
| MONGO_INITIALIZATION_FAILED / PLATFORM_INITIALIZATION_FAILED | Vercel runtime logs (stage and code), database permissions and initial platform configuration. |

No production database changes, credentials, deployment or Git push were performed in preparing this patch. Full application build and live MongoDB tests require installed dependencies and an authorized test deployment. New isolated tests use a fake MongoDB adapter; they verify control flow, not connectivity to Atlas. Run `npm ci` in both services, then `npm test` in backend and `npm run build` in frontend. The separate workflow test requires a disposable replica-set `TEST_MONGO_URI`.
