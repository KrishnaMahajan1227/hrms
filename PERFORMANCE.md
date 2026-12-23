> **Megvica setup** · Open [START-HERE.html](START-HERE.html) locally. Deploy both services. As the designated manager or admin, open Projects & tasks → Megvica setup and review the preview. Use Update assignments for existing V6 imports. Import once is for first setup only.

# HR Suite performance update

Patch `megvica-worklane-7` keeps the existing two-service configuration, sign-in flows and MongoDB database. The frontend and backend must be released together because the updated screens use two additional read endpoints.

## Deploy to your existing Vercel project

1. Extract this archive and merge the contents at the existing repository root. Keep `.git`, private uploads, local environment files and the environment variables in Vercel. The root contains `vercel.json`, `backend/`, `frontend/` and `shared/`.
2. Deploy both services together through the current project. No new environment variable, separate cache server or manual data migration is required. The first database connection can take longer while additional indexes are created.
3. Open `/api/health` and check that `patch` is `megvica-worklane-7`. Open `/api/ready` and confirm that `database` is `connected`. Refresh existing browser tabs once to load the updated bundle.
4. Check the Employee attendance calendar and switch between personal and team views with a manager account. Confirm that a saved change is visible after returning to the screen. Use a test account for any write checks.

The live site and production database were left untouched. A code rollback restores the previous matching services. It does not undo a confirmed data import. The added indexes and setup record can stay in the database.

## What changed

- Protected requests read the current account, company status and linked employee in one database command. Each server request still checks the signed token, session version, role, modules and applicable access rules.
- Personal attendance combines five reads in one API response. Team attendance returns 50 records per page with the original filters. Older API clients can omit the page parameter to keep the original response shape.
- Personal leave requests and balances are scoped on the server. Staff see team data according to their role. Leave analytics load their chart code only when needed.
- The directory can display people while edit options load. Legacy reporting-role sync runs when an eligible mismatch is detected. Task totals are calculated from the relevant timesheet entries.
- Opening a page can start fetching the selected screen and its data together. Duplicate in-flight reads share a request. The notification bell refreshes periodically and after relevant changes.
- Successful small JSON reads may be reused in memory for 8 seconds, or 20 seconds for holidays, organization data and placement options. A write invalidates reads. Account changes reset them. Payroll, authentication, platform requests and file downloads bypass this cache. No API results are added to browser storage. Changes made elsewhere can take until the next refresh to appear.
- Hosted startup stores a setup signature in `hr_runtime_setup` only after the indexes and platform setup succeed. A matching setup can be reused on cold starts for 24 hours. Schema-index changes and changes to the presence of the initial platform password trigger setup again. After a partial database restore or manual index removal, set `HR_FORCE_SETUP=1` for a recovery deployment, check readiness, then remove it and redeploy. Leave it unset for normal operation.

## Earlier performance verification (performance-1)

The frontend passed lint and a production build. All 58 automated tests passed using Node.js 22.20.0 and an isolated MongoDB 7.0 replica set. Chromium navigation checks covered Employee, Manager, HR, Admin and Superadmin accounts. The tests used synthetic data only.

| Employee screen | Original | Updated |
| --- | ---: | ---: |
| Attendance reload, API requests including session and bell | 8 | 3 |
| Leave opened from attendance, API requests | 6 | 2 |
| Immediate return to attendance, API requests | 6 | 0 |
| Reload to calendar grid, median | 824 ms | 306 ms |
| Return from leave to calendar grid, median | 260 ms | 22 ms |

Each timing is the median of seven local Chromium runs with a warm API process, the same seeded data and 100 ms added per API request. The timer stopped when the calendar grid appeared in the page. Immediate returns were within the reuse window, without an intervening write. These results illustrate the change under controlled conditions. Live timings depend on network latency, database location and cold starts.

A separate startup check used the original database schema, then the updated schema, on a local replica set. With a database connection already established, a second initialization used two MongoDB commands instead of 132. This excludes network connection establishment and application queries.
