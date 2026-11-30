# Architecture & Decisions

## Layout
Separate repo from the GP data-processing repo (which holds salaries/GM). GP does not know about this
app: **this repo owns every import/export**. Reads of the local GP SQLite DB are read-only, use an
explicit column allowlist (never `SELECT *`, checked against SENSITIVE) and run from this repo:
`GP_DB_PATH=... npm run sync:reference` (see `scripts/sync-reference.ts`).

- Portal repo owns the Drizzle schema (`src/db/schema.ts`) and generates `contract/portal_schema.json`
  (tables, columns, types; each table tagged `reference` = local->cloud or `submission` = cloud->local).
- CI here fails if the contract is stale vs the schema.

## Data flow
- Reference data (one-way, local -> portal, overwritten per sync): employees, reporting_lines, projects, assignments.
- Submissions (portal -> local, append-only, staged): task_entries (with hours), learning_entries,
  ai_achievements, form_submissions (JSON payload against form_definitions).
- Transactional submissions sync without approval; forms flagged requires_approval sync only when `approved`.
- Pulls are idempotent via sync_batch_id; cloud rows are never deleted.

## Auth
- Clerk handles authentication: invite-only, company domain, MFA for lead and above.
- Clerk user -> employee_id via verified email against `employees` (not Clerk metadata).
- Roles stored in `user_roles` table, admin-managed. Unknown email => "no access".

## Roles
Employee (own) · Lead (team) · Manager (reporting subtree) · DU head (all, approvals) · Admin (roles, forms, audit, and full read access to all employee data; changed 2026-11-28).

## task_entries
(id, employee_id, project_id, work_date, description, hours REAL NOT NULL CHECK(hours>0 AND hours<=24),
source, external_ref, status, sync_batch_id, created_at); unique (source, external_ref) for imports;
warn when daily total > 12h.

## Phases (status in docs/TODO.md)
1. Foundation: scaffold, Clerk, Turso, schema + contract, data-access layer, audit log, reference sync, role admin. **Done.**
2. **Reference-data validation by delivery managers** (current goal) + time entry in use.
3. Later: learning & AI achievements entry, pull-back to local staging, Jira/ADO import, lead/manager views.
4. Later: forms builder, approvals.

## Reference-data validation (implemented 2026-11-30)
Two sources of truth sit side by side: **HR data** (synced from the local GP db, rows `source='hr'`) and
**portal corrections** proposed by delivery managers (DMs) and approved by an admin (rows `source='portal'`).
We do not depend on HR data forever; a correction stays in force until HR itself agrees.

Org model: DD -> DM -> RM -> Employee. A DM can also be an RM.
| Org level | Portal role | Sees / may do |
|---|---|---|
| DD | `du_head` | everything; approves corrections |
| DM | `manager` + `delivery_scopes` rows | **review** everyone in the accounts/streams they own |
| RM | `manager` | own reporting subtree (time entries) |
| Employee | `employee` | self |
`delivery_scopes (employee_id, scope_type account|stream, scope_id)` is admin-managed (`/admin/scopes`; adding a scope
grants `manager` if the person has no role). Decision 2026-11-30: a DM sees **all data** for people in their accounts and
streams ("as per hierarchy"), so `employeeScope()` includes the DM scope (`dmScope()`), and `reviewScope()` (who may
validate/propose corrections) is the same set. Billing type (Fixed / T&M) is shown to DM and above only.

Tables (portal-only): `delivery_scopes`, `data_validations` (append-only confirm/flag history),
`data_corrections` (field: manager | designation | account | assignment_add | assignment_remove; `hr_value` = HR value
at proposal; status pending | approved | rejected | resolved).

Flow: DM confirms/flags at once (`/review`) or proposes a change -> admin/du_head approves at `/admin/corrections`
(never their own proposal) -> approval applies the change to the main tables (manager = a `reporting_lines` row with
`source='portal'` and a later `effective_from`, so scoping needs no special case).

Sync interaction (`reapplyApproved` in `src/lib/data/corrections-core.ts`, same transaction as the sync):
- Sync replaces only `source='hr'` rows, then re-applies every approved correction.
- HR now equals the correction -> status `resolved`, portal row released, HR governs again (audited).
- HR changed to a different value since the proposal -> correction stays, new HR value recorded, `correction.hr_mismatch` audited once.

## UI shell (2026-11-30)
Routes live in the `(app)` group with a shared collapsible sidebar (`src/components/Sidebar.tsx`, GP-style):
- Me: `/profile/[id]` (own profile; managers open anyone in their hierarchy), `/` Daily task log
- People: `/team` (filterable table: search, account, project, reports-to, status, billing for DM+), `/review` (DMs)
- Admin: `/admin/corrections`, `/admin/roles`, `/admin/scopes`
A profile shows details (email, phone, base/work location, account, projects, reporting manager, delivery manager(s)
= owners of the person's account/streams), the Unity/client monthly summary (identical logic to the GP person view:
Unity/client hours, WFO days and average, leave days, absent days, From/To month) and recent portal task entries.
A profile outside the viewer's hierarchy returns 404. Task log: an entry identical to one already logged by the same
person (project, date, hours, description) is rejected; enforced in the data layer with a conditional insert (no unique
index, because rows are never deleted and prod already holds one older duplicate).

## Operations
- Re-sync reference data (manual): `GP_DB_PATH=<path to projects.db> npm run sync:reference -- --yes`
  with `TURSO_DATABASE_URL`/`TURSO_AUTH_TOKEN` exported from the env file (use `--dry-run` first). Idempotent.
- Re-sync Unity/client timesheet days (monthly): `GP_DB_PATH=... npm run sync:timesheets -- --yes` (replaces `timesheet_days`
  and `attendance_days`; reads only date, day type, Unity/client hours, WFO hours; skips people not in the portal).
- Pull self-entered phones into GP: `GP_DB_PATH=... npm run pull:profile -- --yes`. Takes a consistent backup of the GP db
  first (GP `backups/`), adds `employees.phone` if missing, copies pending phones, marks them synced.
- Apply schema changes to prod: `npm run db:migrate` with the same env. Check `TURSO_DATABASE_URL` is set first:
  drizzle falls back to `local-dev.db` otherwise.
- Previews are disabled; Turso env vars exist for Vercel Production only. Local dev uses `local-dev.db`.

## Auth & data-access implementation (Phase 1)
- `src/proxy.ts` only runs `clerkMiddleware()` so `auth()` works; it does not protect routes.
- `src/lib/auth/session.ts` `requireSession()`: Clerk user -> *verified* primary email ->
  `resolveSessionByEmail` (employees JOIN user_roles). No match, inactive employee or no role => `/no-access`.
- `src/lib/data/scope.ts` `employeeScope(session, column)` is the single place that turns a role into an SQL
  predicate (employee self · lead direct reports · manager transitive subtree · du_head and admin all · unknown none).
  Reporting lines are effective-dated: latest `effective_from <= today` applies.
- Writes build an `auditInsert(...)` and commit it with the write in one `db.batch`.
- Local dev: `npm run db:local` (migrate + synthetic org) then `DEV_AUTH_EMAIL=<email> npm run dev`.
  The bypass is active only when `NODE_ENV=development` and not on Vercel.

## Reference sync mapping (scripts/sync-reference.ts)
- employees: GP `employees` with a work email (lowercased, de-duplicated: active wins, then newest id);
  portal `employee_id` = GP internal employee_id (text). Name = canonical alias.
- reporting_lines: GP stores the manager as `Name (accion_id)`; resolved to an FK on `employees`.
  Unresolvable/self managers become NULL. GP has no "lead", so `lead_id` is NULL until set otherwise.
- projects = GP **streams** (GP logs time against streams); assignments = primary + secondary streams.
- employees/projects missing from GP are marked inactive (never deleted); only `source='hr'` reporting_lines/assignments are replaced, then approved corrections are re-applied.
- Employees without an email are skipped (they cannot sign in).
- Also exported: base/work location and billing type (commercial model only, never a rate). Phone is NOT in GP: people enter it in the portal.
