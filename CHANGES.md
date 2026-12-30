# What changed

- Timesheet notes are required. Timesheet reports download as Excel or PDF (Admin and Manager).
- Admin: company-wide reports, leave settings, automatic leave renewal every 1 January.
- Maternity leave is recorded by Admin, HR or the employee's Manager.
- Security fixes: CSV formulas, offer fields, resume links, access grants, hidden internal fields.
- Superadmin: Overview, Companies, Activity and Account sections, with Excel/PDF downloads.

## Before going live
1. Back up the database.
2. Copy your own `backend/.env` in (see `backend/.env.example`). Change any password or key that was shared earlier.
3. Run `Start-HR-Suite.cmd`, or `node start.cjs`.
4. Sign in as each company Admin and save Leave > Leave settings before 1 January.
