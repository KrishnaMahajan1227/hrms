# HR Suite

This release contains the React frontend, Express backend, the compiled web app and the 12 original upload files. MongoDB holds accounts, employees, leave balances, attendance and payroll history. The supplied source archives contained no database export. Existing organisations can connect a restored copy of their database. The files under `private/uploads` retain their original names and are outside the web root.

**First installation:** Configure the database and signing secret below, install the backend dependencies, then run `npm run setup:superadmin` in `backend` before starting the service. Use the common login page to administer company registrations.

## Employee departments and designations

In Organization Structure, HR or Admin can add a department and assign a designation to it, or select All departments for a shared designation. In Employee Master, select the department first, then choose the designation. A new company starts with common IT and corporate departments. Existing employee assignments remain available when editing. When upgrading an existing database, the application account needs permission to create and drop indexes for departments, designations and locations.

## Windows quick start

Extract the entire ZIP. The correct project folder contains **Start-HR.cmd**, **start-hr.cjs**, **backend** and **frontend** side by side. Launch **Start-HR.cmd** from that folder. It installs the locked backend dependencies, checks the database, provisions the platform account if needed and serves the compiled web app. Open the localhost address printed in the terminal. Node.js 22.12+ and a reachable MongoDB replica set are required.

For this update, extract the new release into a fresh folder and place your original **scripts.zip** beside **Start-HR.cmd** before the first launch. The launcher reads the backend .env from that archive locally, imports the database, signing and workspace settings and leaves an existing backend/.env intact. Alternatively, copy your existing backend/.env into place. Keep the original scripts.zip private. The ZIP contains only an example configuration. A fresh installation creates backend/.env with a generated signing secret and local connection. To connect your hosted database, edit MONGO_URI and relaunch. If an existing Superadmin has forgotten their password, stop the app, open PowerShell in the **new release folder** and run `Set-Location backend`, then `node .\scripts\setup-superadmin.js --reset-password`. This intentionally signs out existing Superadmin sessions.

The public entry is `/`. Signed-in company users enter `/dashboard` and Superadmin enters `/platform`. Visiting a permitted protected page while signed out returns you there after login. Explicit logout takes you to the common sign-in page.

## Run the packaged application

Use Node.js 22.12 or newer and MongoDB running as a replica set or sharded cluster. Transactions keep approvals, leave balances and account provisioning consistent. The packaged frontend is ready to serve.

1. In `backend`, copy `.env.example` to `.env`. Set `MONGO_URI` to your database connection, including the database name. Set `PUBLIC_TENANT_ID` to your case-sensitive workspace name if you want to accept job applications at `/apply`.
2. Generate a signing secret with the command below and put its output in `JWT_SECRET`. Keep this value stable across restarts and instances.

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

3. From `backend`, run `npm ci --omit=dev`. For an optional administrator in a legacy workspace, temporarily add these four entries to the backend `.env`, fill in your details, then run `npm run provision:admin`. Remove the four entries after provisioning. An existing administrator can sign in directly.

   ```dotenv
   ADMIN_TENANT=
   ADMIN_EMAIL=
   ADMIN_NAME=
   ADMIN_PASSWORD=
   ```

   Use at least 12 characters and at most 72 UTF-8 bytes for the password. The same command with `-- --reset-password` recovers the administrator account matching that tenant and email and signs out its sessions.

4. Run `npm run start:production` from `backend`. Open `http://localhost:5000`. The same process serves the interface and `/api`. For a live domain, run it as a persistent Node service, place the service behind HTTPS, restrict access to MongoDB and enable database backups. Keep the backend working directory and the relative `../frontend/dist` path together.
5. In **Employees**, create profiles and distribute their individual initial passwords privately. In **Team access**, select the appropriate role and assign reporting managers. Create a profile with the administrator’s login email if that administrator also needs personal attendance and leave. Staff can change their password under **My Workspace**.

For a disposable local database with MongoDB Community Server and mongosh installed, create an empty data directory. Start `mongod --replSet rs0 --bind_ip 127.0.0.1 --dbpath <your-data-directory>`, then run `mongosh --eval "rs.initiate()"` in another terminal. The example connection uses this local replica set. Use your authenticated database connection for a hosted deployment.

## Common login, company registration and employee sign-in

With the backend database and signing secret configured, run `npm run setup:superadmin` from `backend`. At the hidden prompt enter your chosen initial password for **mahajankrishna2212@gmail.com**. You can also supply `SUPERADMIN_INITIAL_PASSWORD` privately on first server start, then remove it. Existing accounts keep their passwords on restart. Sign in at **/login**, set a different private password and sign in again to open **Company administration**. For operator recovery, run `npm run setup:superadmin -- --reset-password` on the backend host. It revokes existing platform sessions.

1. A company representative selects **Register a company**, enters their company and contact details, and chooses a personal password.
2. Superadmin verifies independently that the named contact submitted the request and approves the company.
3. The owner signs in at **/login** with the same work email and password. If a pending registration predates this release or was created from the Superadmin dashboard, use **Approve with an initial password** and share that password privately with the verified owner.
4. HR or Admin creates employees in **Employees** and privately provides their initial passwords. Employees sign in and set a personal password within seven days. Use **Team access** to assign the role and reporting manager.
5. For deployment behind a reverse proxy, apply login traffic limits at the proxy as well. The app counts attempts by account and by connection IP. The packaged production web app and API run on the same origin.

**Account recovery.** For an already approved owner who cannot sign in, Superadmin opens **Reset owner password** in the company directory and sets an initial password. For an employee, Admin uses **Team access → Reset password**. Resets revoke existing sessions. Each user signs in and replaces the initial password before accessing company data. The public registration form cannot reset an existing password.

**Company administration.** Use **Add company** to create a pending registration. Pending and rejected registrations can be edited or deleted. Approved companies can be renamed, suspended, archived and restored. Total users includes activated, awaiting setup (including expired initial passwords), and individually disabled accounts. Counts describe accounts within each company. Company suspension blocks the whole workspace and preserves its account counts. The summary spans all companies, including those outside the current filter. Select **Refresh** to reload counts after changes made in another workspace.

## Access and workflows

| Access | Responsibilities |
| --- | --- |
| Admin | Provisions accounts, grants work assignments, changes reporting lines, resets passwords, suspends access and operates HR workflows. |
| HR | Maintains records, reviews leave at the first stage, publishes notices and reminders, manages recruiting, shifts, holidays, payroll and review cycles. |
| Manager | Reviews direct reports’ timesheets, leave, attendance requests and performance. Has personal self-service when linked to an employee record. |
| Employee | Punches in and out, logs time by project, requests leave and attendance corrections, selects optional holidays, views notices and accesses personal payslips and reviews. |
| Recruiter | Employee self-service plus jobs, candidates, interviews, offers and hiring. Hiring creates a login and an onboarding checklist. |
| Payroll specialist | Employee self-service plus salary structures, payroll cycles, registers and payslips. |
| IT operations | Handles IT support, onboarding setup, equipment handover and equipment return at exit. |
| Team lead and Delivery manager | Each has Manager access for their direct reports, including expense decisions and project handovers. |
| Facilities coordinator | Handles workplace requests and confirms facilities clearance at exit. |
| Security officer | Handles security requests and confirms access review at exit. |
| Finance controller | Reviews approved claims, records reimbursement references and clears final settlement at exit. |
| Internal auditor | Reads the timestamped activity log and uses personal employee services. |
| Executive | Views aggregated headcount, attendance and outstanding work by department or category. |

Use **Designation** for job titles such as developer, QA engineer, designer, DevOps engineer, intern or technical lead. Team access determines permissions independently of the job title. Choose one access profile per account. Team lead and Delivery manager use Manager permissions. The other specialist profiles retain Employee self-service. Notices can target everyone, a base role or a specific duty.

- **Time and attendance.** An employee can submit several project entries per day. Submitted weeks lock for review. A rejected week reopens with feedback. Attendance supports overnight punch-out within 24 hours and reviewable corrections for missed punches.
- **Leave.** Employees can request full or half days, work from home or on-duty time. HR reviews leave first, followed by the reporting manager or an administrator. Final approval debits applicable balances once. Optional holiday approval records paid leave for that employee independently of ordinary leave balances. Rejections preserve the reason. Employees can withdraw pending leave, attendance corrections and optional holiday selections. Once selected, an active optional holiday is protected from calendar changes that would invalidate the selection.
- **Notices.** HR and administrators can schedule in-app notices and reminders by audience and expiry. The board and dashboard refresh every minute while open. The dashboard also shows incomplete timesheets and pending reviews.
- **Service desk and expenses.** Employees file HR, IT, security, facilities and payroll enquiries. The assigned function takes ownership and records a resolution. For an INR expense claim, the reporting manager or administrator decides the claim and Finance records the reimbursement reference or returns it with a reason. The employee can file a revised claim. Reimbursement records reflect payments made through your company payment system. Dashboard reminders link reviewers to their queue.
- **Exit clearance.** HR or Admin starts the checklist. The reporting manager, IT, security, facilities, finance and HR each record their clearance. An administrator can cover a missing reviewer. After the last working day is reached and all checks are recorded, an administrator completes the exit and disables the account. Reassign any direct reports first. New or rebuilt payroll cycles exclude employees whose completed exit predates the month.
- **Recruitment.** Open **Jobs → Public careers page** to share the application link for your company. It lists the company’s open positions and routes applications to its recruiting team.
- **Payroll.** Configure salary structures, review the monthly attendance summary, close the cycle, compute the run and check the generated payslips. Reconcile a representative cycle against your company payroll before issuing live payslips.
- **Employee access.** Deactivation preserves records. Reassign a manager’s direct reports before changing or disabling that manager’s access. Password changes, account resets, role changes and logout revoke existing sessions.
- **Company settings.** The initial leave balances are 10 casual, 7 sick and 90 maternity days. HR can set an employee’s available balance in **Leaves → Leave balances → Adjust**, including an opening allocation or annual rollover. Each adjustment records the previous balance and reason. Working-day counts use Monday to Friday and location-specific mandatory holidays. The attendance job runs at 23:59 India time while the server is running. Confirm these defaults and your salary policies before enrolling staff. For existing data, check the original attendance timezone against the configured server timezone.

## Frontend development and verification

Run `npm ci` and `npm run dev` inside `frontend`, with `npm start` running in `backend`. Vite proxies /api from its development server to the port configured in backend/.env (default 5000). The frontend also uses same-origin /api with a legacy localhost VITE_API_URL. A separate hosted HTTPS API can be configured explicitly. After changing the frontend, run `npm run lint` and `npm run build` to regenerate the packaged web app.

Run the integration suite with `npm test` from `backend` after setting `TEST_MONGO_URI` to a dedicated test replica set. The suite creates and drops a uniquely named test database. The database account must permit both operations. With no test connection configured, the suite reports a skip.

The release was exercised with synthetic accounts. Checks cover authentication, reporting scope, the ten specialist and line-management assignments, concurrent leave requests, holiday selection, attendance corrections, timesheet decisions, review cycles, hiring retries, targeted reminders, service routing, expense decisions, withdrawal and cross-functional exit clearance. Production-mode browser checks cover role-specific screens, responsive layouts and payslip downloads.

Cycle close refreshes attendance and freezes the reviewed payroll lines. Rebuilding an open cycle preserves manually adjusted earnings and deductions. Computing a completed run again returns the same payslips. The engine uses the salary structure effective on the 15th of the selected month.

Landing photograph by fauxels, via [Pexels](https://www.pexels.com/photo/people-working-3184650/).
