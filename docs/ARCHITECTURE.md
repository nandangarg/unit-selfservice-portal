# Architecture & Decisions

## Layout
Separate repo from the GP data-processing repo (which holds salaries/GM). The two meet only at
(a) Turso and (b) `contract/portal_schema.json`.

- Portal repo owns the Drizzle schema (`src/db/schema.ts`) and generates `contract/portal_schema.json`
  (tables, columns, types; each table tagged `reference` = local->cloud or `submission` = cloud->local).
- GP repo vendors the contract; its exporter writes only contract columns and CI rejects columns
  matching `ctc|salary|rate|gm|cost|fx`.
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

## Phases
1. Foundation: scaffold, Clerk, Turso, schema + contract, data-access layer, audit log
2. Employee flows: tasks/hours, learning, AI achievements, pull-back
3. Lead/manager views, Jira/ADO import
4. Forms builder, approvals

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
