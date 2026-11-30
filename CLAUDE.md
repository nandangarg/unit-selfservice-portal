# Unit Self-Service Portal — Claude Instructions

Next.js (Vercel) + Clerk (auth only) + Turso + Drizzle. See docs/ARCHITECTURE.md.

## Hard rules
- NEVER add compensation data (CTC, salary, rate, GM, cost, FX) to schema, seeds, fixtures or logs.
  `npm test` and `npm run contract` enforce this; do not weaken the SENSITIVE pattern.
- Only `src/lib/data/**` may import `@/db` (ESLint enforced). Every data function takes a session and
  scopes by role AND reporting relationship. Deny by default. Middleware is routing only, not security.
- Turso credentials are server-only. Never import `@/db` in client components.
- audit_log is append-only. Log every write and approval.
- Schema change => `npm run db:generate` and `npm run contract`, commit both.
- GP data repo is read-only input and knows nothing about the portal. All imports/exports live here
  (`scripts/sync-reference.ts`): explicit column allowlist, never `SELECT *`, never compensation columns.
- Next.js here is a newer version than training data: read `node_modules/next/dist/docs/` before writing Next code.
- Previews are disabled: single Turso DB (real data). Set `TURSO_*` for the Production environment ONLY on
  Vercel so preview builds fail closed. Never put `TURSO_*` in a local `.env`; local dev uses `local-dev.db`.

## Gotchas
- Drizzle: in raw `sql` select-list subqueries never interpolate a column (`${employees.employeeId}`): single-table selects drop the
  table prefix, so `x.employee_id = employee_id` matches every row. Use `OUTER_EMPLOYEE_ID` from `src/lib/data/scope.ts`.
  Tests must use rows with different values so a "matches everything" bug cannot pass.

## Backlog
`docs/TODO.md` is the living feature list. Update it in the same commit whenever a feature starts, changes scope or finishes.

## Commands
`npm run typecheck | lint | test | contract:check | db:generate`
