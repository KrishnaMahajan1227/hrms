> **Vercel deployment:** see `../DEPLOY_VERCEL.md` for the current multi-service configuration. This source package does not contain a prebuilt dist or live environment files.

# HR Suite

**Release hr-suite-2026.12.17** · React and Vite frontend · Express API · MongoDB

The combined download contains both projects, their lockfiles, tests and the frontend source. Keep the `backend` and `frontend` folders beside each other. If using the individual downloads, extract both to the same parent folder. Each archive already includes its named folder.

## Run with your current accounts

1. Stop the previous HR Suite backend and Vite server. Back up your database and keep your previous project intact. This release uses the project's existing company initialization and index upgrade on startup.
2. Extract the new package to a clean folder. Copy the **previous backend/.env** to **backend/.env**. Keep your original database name and JWT secret. Restore the contents of your old **backend/uploads** there if applicable. Credentials, employee files, development databases and node_modules are excluded. Leave the new frontend configuration at its defaults.
3. Use Node.js 22.20+ (22.x recommended) with npm and MongoDB Atlas or a MongoDB replica set. Approvals and other transactions need replica set support. The first dependency install requires internet access.
4. On Windows, double-click **Start-HR-Suite.cmd** in the combined folder, or **backend/Start-HR-Suite.cmd**. Leave the terminal open and wait for the ready message. The launcher installs both services and builds the frontend on first use. On other systems or for a terminal start, run these commands from the combined folder.

```sh
node start.cjs --install
cd backend
npm run configure
npm run start:production
```

5. Open [HR Suite](http://localhost:5000) or the URL printed by the server if your PORT differs. Use the same login as before. The backend serves the bundled frontend on that port, including direct page refreshes. Opening index.html directly will bypass the server.

### Connection check

With the app running, open another terminal in `backend` and run `npm run check:running`. This checks the matching release, MongoDB connection and unauthenticated responses for 24 protected API paths. It makes no changes to your records. [API health](http://localhost:5000/api) should report `hr-suite-2026.12.17` and `connected` with the default port.

| Symptom | Check |
| --- | --- |
| Wrong backend or route missing | Stop the old Node and Vite processes. Start this matching pair in a clean folder. Use the printed URL and hard refresh. For a reverse proxy, forward /api and /api/* to this same backend without stripping /api. |
| Port already in use | Stop the previous server or set an unused PORT in backend/.env and restart. |
| Database startup failed | Check MONGO_URI, network/IP access, database account, index privileges and replica set. A standalone mongod cannot run the transaction workflows. |
| Empty list | Verify that MONGO_URI still selects the original database, the company and role are correct, and the employee is linked to the login. Managers see their direct reports in team reviews. |
| Missing profile | Admin and HR can set up departments and designations in Organization structure. Link your own work profile when prompted and check reporting managers in Employees. |
| Temporary password | Change it on first sign-in. Use 12 or more characters and at most 72 UTF-8 bytes. Then sign in again. Ask your administrator to reissue expired access. |

## First use with an empty database

Skip this section when reusing your existing accounts. In `backend`, install packages and run `npm run configure` in an interactive terminal. Provide the Atlas or replica set URI with a database name. The utility generates a random JWT secret when creating a new file. Existing settings are preserved. The example environment file lists optional settings for separate hosting and public vacancies.

Run `npm run setup:superadmin` in that same folder. Enter a private initial password and use the platform email printed by the script. The project retains the original platform owner setting in `backend/utils/platform.js`. After starting the server, sign in and change the initial password. Use company registration on the landing page to request a workspace, then approve it with the platform account. Use a distinct company administrator email. Platform access and company access are separate.

## How the updated workflows work

- **Attendance** opens immediately for employees. The employee menu, search and saved dashboard links also follow this behavior. Manager, HR and Admin retain their workspace dashboards.
- **My goals** lets employees set personal goals and update progress. Under Team goals, managers assign goals to direct reports and provide feedback. HR and Admin can work across their company. Assigned goal details stay under reviewer control.
- **Reviews** stay separate from goals. HR or Admin creates a cycle, generates reviews and opens the cycle. The employee submits ratings and the progress of personal goals overlapping the period is recorded with the review. A reviewer assesses the submission. HR or Admin moves to calibration, finalizes ratings and closes the cycle. Changes to a goal after submission do not rewrite that submitted snapshot.
- **Notice board and Notifications** provide in-app delivery. Manager, HR and Admin can post now or schedule notices and reminders. Select everyone, a role, a reporting team, a department, a project, one person or several people. A team means employees linked to that reporting manager. Named and group selections use active linked employees when the post is created. Everyone and role audiences follow current accounts. Project choices for managers are limited to projects they own. Managers manage their posts. HR and Admin can moderate company posts. The bell refreshes during navigation, on focus and periodically.
- **Timesheets** separate personal entries from team decisions. Pick a week, add time by day, save a draft and submit. Reviewers can approve or return entries. The entry footer keeps the primary actions visible. Forms, modal footers, payroll controls and bulk decisions have sticky actions where applicable. Row actions stay with their records.
- **Account** has password visibility controls, confirmation and a password checklist. The landing page includes a role tour, workflow overview and help.

## Development and tests

For live frontend editing start the backend, then in a second terminal run the following from the combined folder.

```sh
cd frontend
npm ci
npm run dev
```

Open [the Vite development server](http://localhost:5173). The Vite proxy uses the sibling backend PORT, defaulting to 5000. Set VITE_DEV_PROXY_TARGET only if you need another development target. Avoid copying an old frontend .env. For independently hosted frontends, set VITE_API_URL to the HTTPS API origin before building and CORS_ORIGINS on the API. Keep secrets out of VITE variables. For the packaged server, leave those frontend settings blank.

- In frontend, run `npm run lint` and `npm run build`. The build replaces frontend/dist. Restart the backend if you built the frontend after first starting it.
- In backend, use `npm ci` for development tools and `npm run dev` for automatic restarts. Run `npm test` with both source folders present. To include database tests set TEST_MONGO_URI in the shell to a dedicated disposable replica set. The workflow suite creates and drops a randomly named test database. It skips the database suite if the variable is absent. Keep production credentials out of the test environment.

## Verification

The release was tested with Node.js 24, a local MongoDB 7 replica set and synthetic accounts. All 40 automated tests passed with the database suite enabled. Checks covered tenant isolation, employee setup, roles, projects, attendance, leave, payroll, recruitment assignments, timesheets, targeted notices, goals, reviews, account recovery and exits. Frontend lint and production build passed.

Chromium checks covered desktop and mobile navigation, first-login password change, employee creation, personal attendance routing, targeted delivery and read state, goal assignment, feedback, review calibration, timesheet submission and approval, and project creation. These checks used a separate test environment. They did not access your live records or run the Windows launcher on a Windows machine.
