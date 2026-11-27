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

## Reference-data validation (planned, current goal)
Delivery managers review the data loaded from GP (employees, reporting lines, assignments) through the portal
and confirm or flag it.
- Reference tables are **overwritten by every sync**, so a correction must never edit them in place or the next
  sync reverts it. Corrections and confirmations are stored as portal-owned/submission rows (own table, audit-logged)
  and shown alongside the synced values.
- Open questions are tracked in docs/TODO.md (who counts as a delivery manager, how corrections flow back to GP owners).

## Operations
- Re-sync reference data (manual): `GP_DB_PATH=<path to projects.db> npm run sync:reference -- --yes`
  with `TURSO_DATABASE_URL`/`TURSO_AUTH_TOKEN` exported from the env file (use `--dry-run` first). Idempotent.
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
- employees/projects missing from GP are marked inactive (never deleted); reporting_lines/assignments are replaced.
- Employees without an email are skipped (they cannot sign in).
