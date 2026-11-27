# Unit Self-Service Portal

Employee / lead / manager self-service portal: task & hours entry, learning, AI achievements,
and custom forms (participations, nominations) with approvals and audit logging.

**Stack:** Next.js (Vercel) · Clerk (authentication only) · Turso/libSQL · Drizzle ORM

## Security principles
- This repo and its database must never contain compensation data (CTC, salary, rates, GM, cost).
- Authorization is enforced server-side in a single data-access layer (`src/lib/data/`), by role AND reporting relationship. Middleware is routing/UX only.
- Turso credentials are server-only. Single real-data DB: previews are disabled and Turso env vars are Production-only; local dev uses a synthetic `local-dev.db`.
- Audit log is append-only.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for design and decisions and [docs/TODO.md](docs/TODO.md) for the feature backlog.
