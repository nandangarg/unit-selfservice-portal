/**
 * Reference-data sync: local GP SQLite (read-only) -> portal DB (Turso or local file).
 * The portal repo owns this exporter; the GP repo knows nothing about the portal.
 *
 *   GP_DB_PATH=/path/to/projects.db TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... \
 *     npm run sync:reference -- [--dry-run] [--yes]
 *
 * SECURITY (hard rule: no compensation data in the portal):
 *  - GP is opened read-only and ONLY the explicit column lists below are selected
 *    (never SELECT *). Every column name is checked against SENSITIVE at startup.
 *  - Only counts are logged; never names, emails or values.
 *
 * Idempotent. employees/projects are upserted and rows that disappear from GP are marked
 * 'inactive' (never deleted: user_roles and submissions reference them). Only source='hr' rows of
 * reporting_lines/assignments are replaced. Approved portal corrections are then re-applied (or marked
 * 'resolved' when HR now agrees, or audited as a mismatch) in the SAME transaction, so a sync never
 * silently undoes a delivery manager's approved change. Other portal-owned tables are never touched.
 */
import { DatabaseSync } from "node:sqlite";
import { eq, notInArray, sql } from "drizzle-orm";
import { assignments, dataCorrections, employees, projects, reportingLines, syncBatches } from "../src/db/schema";
import { reapplyApproved, type CoreDb } from "../src/lib/data/corrections-core";
import { SENSITIVE } from "./gen-contract";
import { migrateDb, openDb } from "./dev-db";

type Db = ReturnType<typeof openDb>;
type Row = Record<string, string | number | null>;

/** Allowlist: the ONLY columns read from GP. Adding one requires review against SENSITIVE. */
export const GP_QUERIES = {
  employees:
    "SELECT employee_id, accion_id, employee_name, work_email, designation, account_id, stream_id, manager, is_active, base_location, work_location, current_billing_type FROM employees",
  canonicalNames:
    "SELECT employee_id, alias_name FROM employee_aliases WHERE is_canonical = 1",
  accounts: "SELECT account_id, account, display_name FROM accounts",
  streams: "SELECT stream_id, account_id, stream_name, is_active FROM streams",
  secondary:
    "SELECT employee_id, stream_id FROM employee_secondary_accounts WHERE stream_id IS NOT NULL",
} as const;

export function assertAllowlistClean() {
  assertQueriesClean(GP_QUERIES);
}

/** Shared by every GP reader in this repo: no SELECT *, no sensitive column names. */
export function assertQueriesClean(queries: Record<string, string>) {
  for (const [name, q] of Object.entries(queries)) {
    if (/select\s+\*/i.test(q)) throw new Error(`GP query ${name} uses SELECT *`);
    const cols = q.replace(/^select\s+/i, "").replace(/\s+from\s[\s\S]*$/i, "").split(",");
    for (const c of cols.map((x) => x.trim())) {
      if (SENSITIVE.test(c)) throw new Error(`GP query ${name} selects sensitive column ${c}`);
    }
  }
}

export type Extracted = {
  employees: (typeof employees.$inferInsert)[];
  projects: (typeof projects.$inferInsert)[];
  reportingLines: (typeof reportingLines.$inferInsert)[];
  assignments: (typeof assignments.$inferInsert)[];
  stats: Record<string, number>;
};

const str = (v: unknown) => (v == null ? "" : String(v).trim());

export function extractReference(gp: DatabaseSync): Extracted {
  assertAllowlistClean();
  const all = (q: string) => gp.prepare(q).all() as Row[];

  const canonical = new Map(
    all(GP_QUERIES.canonicalNames).map((r) => [str(r.employee_id), str(r.alias_name)]),
  );
  const accountName = new Map(
    all(GP_QUERIES.accounts).map((r) => [str(r.account_id), str(r.display_name) || str(r.account)]),
  );

  // --- employees: need a login email; de-duplicate by email (active first, then newest id).
  const raw = all(GP_QUERIES.employees);
  const stats: Record<string, number> = { gp_employees: raw.length };
  const withEmail = raw.filter((r) => str(r.work_email));
  stats.skipped_no_email_active = raw.filter((r) => !str(r.work_email) && Number(r.is_active) === 1).length;
  stats.skipped_no_email_inactive = raw.filter((r) => !str(r.work_email) && Number(r.is_active) !== 1).length;
  const best = new Map<string, Row>();
  for (const r of withEmail) {
    const k = str(r.work_email).toLowerCase();
    const cur = best.get(k);
    const better =
      !cur ||
      Number(r.is_active) > Number(cur.is_active) ||
      (Number(r.is_active) === Number(cur.is_active) && Number(r.employee_id) > Number(cur.employee_id));
    if (better) best.set(k, r);
  }
  stats.dropped_duplicate_email = withEmail.length - best.size;
  const kept = [...best.values()];
  const byGpId = new Map(kept.map((r) => [str(r.employee_id), r]));
  const byAccionId = new Map(
    kept.filter((r) => str(r.accion_id)).map((r) => [str(r.accion_id), r]),
  );

  const empRows = kept.map((r) => ({
    employeeId: str(r.employee_id),
    canonicalName: canonical.get(str(r.employee_id)) || str(r.employee_name) || str(r.work_email),
    email: str(r.work_email).toLowerCase(),
    designation: str(r.designation) || null,
    du: null,
    account: accountName.get(str(r.account_id)) || null,
    baseLocation: str(r.base_location) || null,
    workLocation: str(r.work_location) || null,
    billingType: str(r.current_billing_type) || null,
    status: Number(r.is_active) === 1 ? "active" : "inactive",
  }));

  // --- reporting lines: GP stores the manager as "Name (accion_id)". Lead is not tracked in GP.
  let unresolved = 0;
  const lines = kept.map((r) => {
    const m = /\(([^()]+)\)\s*$/.exec(str(r.manager));
    const mgr = m ? byAccionId.get(m[1].trim()) : undefined;
    const managerId = mgr && str(mgr.employee_id) !== str(r.employee_id) ? str(mgr.employee_id) : null;
    if (str(r.manager) && !managerId) unresolved++;
    return {
      employeeId: str(r.employee_id),
      managerId,
      leadId: null,
      effectiveFrom: "1970-01-01", // current line; GP history is not exported
    };
  });
  stats.manager_unresolved = unresolved;
  stats.lines_with_manager = lines.filter((l) => l.managerId).length;

  // --- projects = GP streams (GP logs time against streams).
  const streams = all(GP_QUERIES.streams);
  const projRows = streams.map((s) => ({
    projectId: str(s.stream_id),
    name: str(s.stream_name) || `Stream ${str(s.stream_id)}`,
    account: accountName.get(str(s.account_id)) || null,
    status: Number(s.is_active) === 1 ? "active" : "inactive",
  }));
  const projIds = new Set(projRows.map((p) => p.projectId));

  // --- assignments: primary stream + secondary streams, for exported employees only.
  const pairs = new Map<string, { employeeId: string; projectId: string; role: string | null }>();
  for (const r of kept) {
    if (str(r.stream_id) && projIds.has(str(r.stream_id))) {
      pairs.set(`${r.employee_id}|${r.stream_id}`, {
        employeeId: str(r.employee_id), projectId: str(r.stream_id), role: str(r.designation) || null,
      });
    }
  }
  for (const s of all(GP_QUERIES.secondary)) {
    if (byGpId.has(str(s.employee_id)) && projIds.has(str(s.stream_id))) {
      const k = `${s.employee_id}|${s.stream_id}`;
      if (!pairs.has(k)) pairs.set(k, { employeeId: str(s.employee_id), projectId: str(s.stream_id), role: null });
    }
  }
  const assignRows = [...pairs.values()].map((p) => ({ ...p, startDate: null, endDate: null }));
  const assigned = new Set(assignRows.map((a) => a.employeeId));
  stats.active_without_assignment = empRows.filter((e) => e.status === "active" && !assigned.has(e.employeeId)).length;

  Object.assign(stats, {
    employees: empRows.length,
    active_employees: empRows.filter((e) => e.status === "active").length,
    projects: projRows.length,
    assignments: assignRows.length,
  });
  return { employees: empRows, projects: projRows, reportingLines: lines, assignments: assignRows, stats };
}

const chunk = <T>(a: T[], n: number) =>
  Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** One atomic batch (libsql runs db.batch in a transaction). Returns the batch id. */
export async function applyReference(
  db: Db,
  x: Extracted,
): Promise<{ batchId: string; reapplied: number; resolved: number; mismatched: number }> {
  const batchId = crypto.randomUUID();
  const empIds = x.employees.map((e) => e.employeeId);
  const projIds = x.projects.map((p) => p.projectId);
  const total = x.employees.length + x.projects.length + x.reportingLines.length + x.assignments.length;

  type Stmt = Parameters<Db["batch"]>[0][number];
  const stmts: Stmt[] = [db.insert(syncBatches).values({ batchId, direction: "pull" })];
  for (const rows of chunk(x.employees, 50)) {
    stmts.push(
      db.insert(employees).values(rows).onConflictDoUpdate({
        target: employees.employeeId,
        set: {
          canonicalName: sql`excluded.canonical_name`, email: sql`excluded.email`,
          designation: sql`excluded.designation`, du: sql`excluded.du`,
          account: sql`excluded.account`, status: sql`excluded.status`,
          baseLocation: sql`excluded.base_location`, workLocation: sql`excluded.work_location`,
          billingType: sql`excluded.billing_type`,
        },
      }),
    );
  }
  if (empIds.length) {
    stmts.push(db.update(employees).set({ status: "inactive" }).where(notInArray(employees.employeeId, empIds)));
  }
  for (const rows of chunk(x.projects, 50)) {
    stmts.push(
      db.insert(projects).values(rows).onConflictDoUpdate({
        target: projects.projectId,
        set: { name: sql`excluded.name`, account: sql`excluded.account`, status: sql`excluded.status` },
      }),
    );
  }
  if (projIds.length) {
    stmts.push(db.update(projects).set({ status: "inactive" }).where(notInArray(projects.projectId, projIds)));
  }
  stmts.push(
    db.delete(reportingLines).where(eq(reportingLines.source, "hr")),
    db.delete(assignments).where(eq(assignments.source, "hr")),
  );
  for (const rows of chunk(x.reportingLines, 100)) stmts.push(db.insert(reportingLines).values(rows));
  for (const rows of chunk(x.assignments, 100)) stmts.push(db.insert(assignments).values(rows));
  const approved = await db.select().from(dataCorrections).where(eq(dataCorrections.status, "approved"));
  const { stmts: overlay, stats } = reapplyApproved(db as CoreDb, approved, x);
  stmts.push(...(overlay as Stmt[]));
  stmts.push(
    db.update(syncBatches)
      .set({ completedAt: sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, rowCount: total })
      .where(eq(syncBatches.batchId, batchId)),
  );

  await db.batch(stmts as [Stmt, ...Stmt[]]);
  return { batchId, ...stats };
}

async function main() {
  const gpPath = process.env.GP_DB_PATH;
  if (!gpPath) throw new Error("Set GP_DB_PATH to the GP projects.db file.");
  const url = process.env.TURSO_DATABASE_URL ?? "file:./local-dev.db";
  const dry = process.argv.includes("--dry-run");
  const remote = !url.startsWith("file:");
  if (remote && !dry && !process.argv.includes("--yes")) {
    throw new Error("Target is a remote DB; re-run with --yes to confirm.");
  }

  const gp = new DatabaseSync(gpPath, { readOnly: true });
  const x = extractReference(gp);
  gp.close();
  console.log("Extract:", JSON.stringify(x.stats));
  if (dry) return console.log("Dry run: nothing written.");

  const db = openDb(url, process.env.TURSO_AUTH_TOKEN);
  if (!remote) await migrateDb(db);
  const r = await applyReference(db, x);
  console.log(`Synced to ${remote ? "remote DB" : url} (batch ${r.batchId}).`);
  console.log(`Corrections: ${r.reapplied} re-applied, ${r.resolved} resolved (HR now matches), ${r.mismatched} HR-mismatch audited.`);
}

if (process.argv[1]?.endsWith("sync-reference.ts")) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
