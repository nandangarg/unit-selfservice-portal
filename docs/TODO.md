# Feature backlog

Living list. Update it in the same commit as the work (move items between sections, add the date when done).
Legend: `[ ]` todo · `[~]` in progress · `[x]` done.

## Current goal: delivery managers validate the loaded data
HR data is one source, DM corrections another; mismatches are kept for approval and audit (see ARCHITECTURE.md).
Built 2026-11-30 (not yet deployed until prod is migrated and `main` is pushed):

- [x] DM model: `delivery_scopes` (account/stream) + `manager` role; DD = `du_head`; RM = `manager` subtree
- [x] Storage: `delivery_scopes`, `data_validations`, `data_corrections`; `source` on reporting_lines/assignments (migration 0001)
- [x] `/review` for DMs (confirm / flag / propose), `/admin/corrections` (approve/reject + progress by account), `/admin/scopes`
- [x] Sync keeps approved corrections; resolves them when HR catches up; audits HR mismatches
- [ ] **Deploy:** migrate prod with 0001 (`npm run db:migrate`), then push `main`
- [ ] **You:** enter DM scopes at `/admin/scopes` (6 DMs in GP, accounts per DM <= 3)
- [ ] Pilot with 1-2 DMs and collect feedback
- [ ] Show DMs the HR rows we could not load (43 active people without email, 8 unresolved managers)
- [ ] Optional: export approved corrections for the HR data owners (not required: portal is a second source)

## Decisions 2026-11-30 (UI round)
Phone: add to GP and portal, people enter their own. Location: base + work. Profile route `/profile/:id`. Duplicate task =
exactly the same data. Billing type: DM and above only. DM sees all data in their hierarchy. Timesheets: replicate the GP
person summary. Syncs are run by Claude locally on request. UI follows GP (sidebar) with improvements allowed.

## Next (small, unblock use)
- [ ] Run `sync:reference`, `sync:timesheets` and `pull:profile` on a schedule (all manual today).
- [ ] The one older duplicate task entry already in prod is untouched; decide whether to mark it.
- [ ] Daily Unity detail (task/description per day) is not exported by design; add only if wanted.
- [ ] Profile: learning, Udemy and AI sections (GP has them) once the learning data is brought in.
- [ ] Per-person history of validations/corrections on the review page; bulk "confirm all in this account".
- [ ] Let DMs propose the lead (`lead_id`) and edit people missing from HR (HR rows without email are skipped).
- [ ] Notify admins of new proposals (email/Slack); reminder to DMs with unreviewed people.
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
- [x] 2026-11-30 Sidebar UI, `/team` table with filters, `/profile/[id]` (details, GP-style Unity/client monthly summary, task log)
- [x] 2026-11-30 Phone (own profile) with pull-back into GP `employees.phone`; locations and billing type (DM+) synced
- [x] 2026-11-30 `sync:timesheets`: Unity/client and WFO days into the portal (12.7k rows, 208 people)
- [x] 2026-11-30 Exact-duplicate task entries blocked; DMs see all data in their hierarchy
- [x] 2026-11-30 DM validation: scopes, review page, approvals, two-source sync overlay (tests: 43 passing)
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
