# Update tasks-without-timeline (29 Dec 2026)

- **Timeline:** only a project has a start date and deadline. Tasks have none. The Timeline tab shows one bar per project. Old task dates stay in the database but are ignored.
- **Timesheet:** "My assigned tasks" lists every open task of the person, with hours this week and in total, plus "Add time" and "Mark done". Any assigned task can be picked on any open day. Team view shows each person's assigned tasks.
- **Task progress (automatic):** Completed = 100%. With estimated hours: logged hours ÷ estimate, at most 95% until completed. Without an estimate: 50% once work starts. In Review = at least 90%. Saving time on a "To Do" task moves it to "In Progress".
- **Project progress (automatic):** average of its tasks, weighted by estimated hours when every task has an estimate.
- **Project status:** becomes Completed when all its tasks are completed and returns to Active when a task is reopened or added. "On Hold" is never changed automatically.

- **New screens:** Projects & tasks has My tasks / Team tasks / Projects tabs with search, project filter and grouped tables. A project opens on its own page. Timesheets has a week strip, a day log with one task picker, grouped assigned tasks, and a team table.
- A task with saved hours shows "In Progress", including hours saved before this update.

Deploy backend and frontend together. No database script is needed.

# Update megvica-projects-3 (23 Dec 2026)

- **Holidays:** no holiday is added automatically. Admin/HR open Holiday calendar → Indian calendar and mark each date Full, Optional or Not a holiday, per location. Official festival dates are included for 2026 and 2027; other years show fixed dates and Good Friday. Add later years in `backend/data/indiaHolidays.js`.
- **Projects:** the owning manager can edit details, status, client, dates, team and project manager, and can use the Timeline view. A Manager with the "Delivery manager" access profile (set in Employees) manages every company project.

## Also in this release

Deploy backend and frontend together. No database script is needed.

- **Working week (per company):** Organization structure → Working week (Admin/HR). Companies whose name starts with "Megvica" default to Monday–Saturday. Other companies stay Monday–Friday until they change it.
- **What follows it:** new leave requests, automatic absence marking, the attendance calendar, payroll working days and the Megvica CRM schedule.
- **After updating:** rebuild any open payroll cycle. A rebuild counts Saturdays for the whole month, so check Saturday attendance first. Approved leave and closed payroll are not recalculated.
- **Delete:** Admins (any project) and managers (their own projects) can delete projects and tasks. Hours already recorded stay in timesheets.
- **Already imported the Megvica plan?** Its dates do not move on their own. Delete both imported projects and run Megvica setup again, or edit task dates. Deleting discards task progress and comments.

> **Megvica project setup** · Open [START-HERE.html](START-HERE.html) locally. After deploying both services, sign in as the designated company manager or administrator and open Projects & tasks → Megvica setup. Only the confirmed import adds projects.

> For an existing Vercel deployment, follow [PERFORMANCE.md](PERFORMANCE.md). This source package does not contain a prebuilt dist or live environment files.

# HR Suite upgrade

This ZIP contains the matching frontend, backend, shared password validator, dependency lockfiles and frontend source (built during setup). It excludes live data, credentials, uploaded employee files and installed dependencies.

## Update on Windows

1. Stop both old servers. Back up the old project, private settings, uploads and MongoDB. Extract this ZIP into a new folder such as `D:\HR-Module-Updated`. Keep the three folders together.
2. Copy your existing `backend\.env` and any files in `backend\uploads` to the matching folders in the new copy. Keep your original `MONGO_URI`, `JWT_SECRET` and company settings. If you use the careers page, keep the relevant tenant setting. Do not copy old node_modules or dist folders.
3. Start your MongoDB replica set or use the existing managed MongoDB connection. Ensure Node.js 22.20 or newer and npm are on PATH. The first install needs internet access to the npm registry.
4. Double-click `START-HR.cmd`. Keep the window open. The launcher installs locked dependencies for both apps, including lucide-react, builds the web app and starts one server. Once it says HR Suite is ready, open the printed URL, normally http://localhost:5000/ . Use Ctrl+C to stop it. You can also run `node start.cjs` from the project root.
5. Sign in using an existing account. If an old page is still open, close it and sign in at the new server URL. Ctrl+F5 refreshes cached assets.

The launcher runs npm ci on first use and after a lockfile, platform or Node ABI change. It also checks for missing direct dependencies. Reinstall and rebuild manually with `node start.cjs --install`. This replaces only installed dependencies and the generated web build. It does not reset user accounts or the database. The launcher uses the local API on the same port, ignoring any earlier VITE_API_URL. Do not start another backend on that port.

## For a new database only

Copy `backend/.env.example` to `backend/.env`. Set MONGO_URI and a private JWT_SECRET of at least 32 characters. Use a replica set or a compatible sharded MongoDB cluster for transactional approvals. A standalone MongoDB instance cannot run the transactions. The default time zone is Asia/Kolkata. Use SUPERADMIN_INITIAL_PASSWORD for a new platform owner, then change the password on first sign-in and remove the bootstrap value from the environment. The existing platform owner address is defined in `backend/utils/platform.js`. Keep secrets out of the frontend and source control.

## Developer mode

Run `node start.cjs --install` from the project root. Then run `npm run dev` in backend and `npm run dev` in frontend in separate terminals. Vite normally opens on http://localhost:5173/ and proxies /api to the backend port. If an old API responds with Route not found, stop older processes and check VITE_DEV_PROXY_TARGET and VITE_API_URL in your local frontend configuration. The bundled server uses same-origin hosting. For a manual production build, run `npm run build` in frontend and `npm run start:production` in backend.

## Using the workspace

- Use the sidebar for role-specific pages. Collapse it with the top-left button, or open it as a drawer on smaller screens. Ctrl+K or Cmd+K searches pages you can access. The platform owner has a separate company administration screen.
- Use Employees to add or edit a person. The department filters designations. The designation suggests the standard role, and eligible managers in the company appear in the same form. Review the reporting manager before saving. People with an existing company login and no employee profile can complete their work details once on their dashboard.
- Personal attendance, leave and timesheets are available to company Admin, HR, Manager and Employee accounts. My workspace and team views are distinct. Another authorized reviewer must correct your own attendance or approve your requests.
- Managers can create projects, assign work and track status. A task overlapping an editable week appears in that person's timesheet. Entering hours on the task updates the same daily entry. Changing the value replaces the daily total. Submitted or approved weeks are locked. The day filter only changes which rows are visible.
- The approval centre groups attendance requests, weekly timesheets and leave. Leave normally moves from HR review to manager review. The server enforces company, reviewer and self-approval checks.

## What changed

- Fixed undefined employee placement dependencies used by setup and add/edit screens. Added tests that exercise this code even without a database.
- Fixed location requests on leave and holiday screens, holiday filter initialization and task-history requests for read-only viewers.
- Restored the role-aware sidebar and mobile drawer. The page finder closes directly on selection. Leave decisions and dates stay visible on narrow screens.
- Attendance corrections preserve local dates and unchanged punch timestamps. Self-edits are disabled. Dashboard refreshes no longer race a new punch.
- Errors on the server include diagnostic route and code location for troubleshooting. The browser keeps a generic response for unexpected server errors.

## Verification

Automated checks used isolated data on a local MongoDB replica set and Chromium. The suite exercises company isolation, login, profile setup, reporting relationships, leave, attendance, payroll, reviews, assignments and timesheet approval. Browser checks used test accounts in all five main roles at 1440, 1024 and 375 pixel widths. These checks do not cover every possible production record, browser or third-party service.

Run `npm run lint` and `npm run build` in frontend. Run `npm test` in backend with TEST_MONGO_URI pointing to a dedicated test replica set. The integration tests create and remove a temporary database. Without TEST_MONGO_URI the database suite is skipped. Never point the test runner at your production system.
