# Feature backlog

Living list. Update it in the same commit as the work (move items between sections, add the date when done).
Legend: `[ ]` todo · `[~]` in progress · `[x]` done.

## Current goal: delivery managers validate the loaded data
The production DB holds the reference data synced from GP. Delivery managers use the portal to confirm or flag it.

- [ ] **Decide who a "delivery manager" is.** GP's `delivery_manager_id` is empty and `dm_dd` (a name) is not exported.
      Options: reuse the `manager` role, add a `delivery_manager` role, or export a DM link. (Needs your call.)
- [ ] Grant portal roles to the delivery managers (admin UI exists at `/admin/roles`; no bulk grant yet).
- [ ] Define scope: a DM sees the people they manage (reporting subtree) or by account/stream. Confirm which.
- [ ] Storage for validation: new table(s) for per-employee `confirmed` / `flagged` + comment and proposed
      corrections (manager, assignment, designation). Must NOT edit reference tables in place (sync overwrites them).
      Needs schema change: `npm run db:generate`, `npm run contract`, migrate prod.
- [ ] Review page for DMs: list their people with synced values, confirm / flag / propose a fix, audit-logged.
- [ ] Progress view for admin: validated vs flagged vs pending, per DM.
- [ ] Decide how accepted corrections reach the GP owners (export file from this repo; GP stays untouched).
- [ ] Surface known data gaps for review (counts from the 2026-11-28 sync):
  - 43 active employees skipped: no work email in GP
  - 43 active employees with no stream assignment
  - 8 managers could not be resolved (left blank)
  - `lead_id` is empty everywhere (GP has no lead concept)
  - 13 duplicate emails de-duplicated (active, newest id wins)

## Next (small, unblock use)
- [ ] Bulk-grant default `employee` role to all active employees (or decide to keep it invite-by-role).
- [ ] Time entry polish: edit/delete own entries before sync, show daily total, project search for long lists.
- [ ] Production Clerk instance (`clerk deploy`), invite-only + company-domain restriction, production keys in Vercel Production.
- [ ] MFA enforcement for lead and above (Clerk setting plus an app-side check).
- [ ] Scheduled/automated reference sync (currently manual: see Operations in ARCHITECTURE.md).
- [ ] Trigger or policy that blocks UPDATE/DELETE on `audit_log` (Turso tokens cannot restrict per table).

## Later (parked by decision)
- [ ] Learning entries and AI achievements entry flows.
- [ ] Pull-back: portal submissions -> local staging file (`synced` status, `sync_batch_id`); GP tables untouched.
- [ ] Jira / ADO time import (needs a sample export; `task_entries` has `source` + `external_ref` unique key ready).
- [ ] Lead / manager team views and summaries (weekly hours per person).
- [ ] Forms builder, participation / nomination forms, approvals (`requires_approval`).
- [ ] Export reporting-line history from GP (currently only the current manager is exported).
- [ ] Source of truth for leads (new data or admin-set).

## Done
- [x] 2026-11 Scaffold: Next.js 16, Drizzle schema, contract generator, schema-safety tests
- [x] 2026-11-27 Clerk auth mapped to employee by verified email; deny-by-default session
- [x] 2026-11-27 Role-scoped data layer (`employeeScope`), audit rows committed with writes
- [x] 2026-11-27 Task entry list and log-time form (assignment check, 12h warning)
- [x] 2026-11-27 Local dev: SQLite + synthetic org (`npm run db:local`), dev auth bypass
- [x] 2026-11-27 Knowledge graph summary (`graphify-out/GRAPH_REPORT.md`)
- [x] 2026-11-28 Production Turso DB created and migrated; Production-only env policy
- [x] 2026-11-28 Admin has full read access and can log time
- [x] 2026-11-28 Reference exporter in this repo (`npm run sync:reference`): 384 employees, 56 projects, 323 assignments
- [x] 2026-11-28 Admin roles page (`/admin/roles`) with audited grant/revoke
- [x] 2026-11-28 Real admin set up (placeholder removed)

## Known technical notes
- Portal `employee_id` is GP's internal employee id (as text); `projects` are GP streams.
- The exporter uses Node's built-in `node:sqlite` (prints an ExperimentalWarning) to read GP read-only.
- `.gitignore` has an uncommitted `.env*` line that would also ignore `.env.example` for new copies.
