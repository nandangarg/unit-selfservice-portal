/**
 * Unity/client timesheet days: local GP SQLite (read-only) -> portal DB. Replaces both tables each run.
 * The portal owns this exporter; GP knows nothing about it. Only the columns the monthly summary needs
 * are read (no task text, no project, no billing fields), for employees already in the portal.
 *
 *   GP_DB_PATH=/path/to/projects.db TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... \
 *     npm run sync:timesheets -- [--dry-run] [--yes]
 */
import { DatabaseSync } from "node:sqlite";
import { eq } from "drizzle-orm";
import { attendanceDays, employees, syncBatches, timesheetDays } from "../src/db/schema";
import { migrateDb, openDb } from "./dev-db";
import { assertQueriesClean } from "./sync-reference";

type Db = ReturnType<typeof openDb>;
type Row = Record<string, string | number | null>;

export const TS_QUERIES = {
  timesheet: "SELECT id, employee_id, date, day_type, unity_hours, client_hours FROM team_daily",
  attendance: "SELECT id, employee_id, date, wfo_hours FROM attendance_daily",
} as const;

export type ExtractedTimesheets = {
  timesheet: (typeof timesheetDays.$inferInsert)[];
  attendance: (typeof attendanceDays.$inferInsert)[];
  stats: Record<string, number>;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown) => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export function extractTimesheets(gp: DatabaseSync, knownEmployeeIds: Set<string>): ExtractedTimesheets {
  assertQueriesClean(TS_QUERIES);
  const all = (q: string) => gp.prepare(q).all() as Row[];
  const stats: Record<string, number> = { skipped_unknown_employee: 0, skipped_bad_date: 0 };

  const timesheet = [];
  for (const r of all(TS_QUERIES.timesheet)) {
    const emp = String(r.employee_id);
    if (!knownEmployeeIds.has(emp)) { stats.skipped_unknown_employee++; continue; }
    if (!DATE.test(String(r.date))) { stats.skipped_bad_date++; continue; }
    timesheet.push({
      id: `t${r.id}`, employeeId: emp, workDate: String(r.date),
      dayType: r.day_type == null ? null : String(r.day_type),
      unityHours: num(r.unity_hours), clientHours: num(r.client_hours),
    });
  }
  const attendance = [];
  for (const r of all(TS_QUERIES.attendance)) {
    const emp = String(r.employee_id);
    if (!knownEmployeeIds.has(emp)) { stats.skipped_unknown_employee++; continue; }
    if (!DATE.test(String(r.date))) { stats.skipped_bad_date++; continue; }
    attendance.push({ id: `a${r.id}`, employeeId: emp, workDate: String(r.date), wfoHours: num(r.wfo_hours) });
  }
  Object.assign(stats, {
    timesheet_rows: timesheet.length,
    attendance_rows: attendance.length,
    employees_with_timesheets: new Set(timesheet.map((t) => t.employeeId)).size,
  });
  return { timesheet, attendance, stats };
}

const chunk = <T>(a: T[], n: number) =>
  Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** One atomic batch: both tables are replaced together or not at all. */
export async function applyTimesheets(db: Db, x: ExtractedTimesheets): Promise<string> {
  const batchId = crypto.randomUUID();
  type Stmt = Parameters<Db["batch"]>[0][number];
  const stmts: Stmt[] = [
    db.insert(syncBatches).values({ batchId, direction: "pull" }),
    db.delete(timesheetDays),
    db.delete(attendanceDays),
  ];
  for (const rows of chunk(x.timesheet, 150)) stmts.push(db.insert(timesheetDays).values(rows));
  for (const rows of chunk(x.attendance, 150)) stmts.push(db.insert(attendanceDays).values(rows));
  stmts.push(
    db.update(syncBatches)
      .set({ completedAt: new Date().toISOString(), rowCount: x.timesheet.length + x.attendance.length })
      .where(eq(syncBatches.batchId, batchId)),
  );
  await db.batch(stmts as [Stmt, ...Stmt[]]);
  return batchId;
}

async function main() {
  const gpPath = process.env.GP_DB_PATH;
  if (!gpPath) throw new Error("Set GP_DB_PATH to the GP projects.db file.");
  const url = process.env.TURSO_DATABASE_URL ?? "file:./local-dev.db";
  const dry = process.argv.includes("--dry-run");
  const remote = !url.startsWith("file:");
  if (remote && !dry && !process.argv.includes("--yes")) throw new Error("Target is a remote DB; re-run with --yes to confirm.");

  const db = openDb(url, process.env.TURSO_AUTH_TOKEN);
  if (!remote) await migrateDb(db);
  const known = new Set((await db.select({ id: employees.employeeId }).from(employees)).map((r) => r.id));
  const gp = new DatabaseSync(gpPath, { readOnly: true });
  const x = extractTimesheets(gp, known);
  gp.close();
  console.log("Extract:", JSON.stringify(x.stats));
  if (dry) return console.log("Dry run: nothing written.");
  const id = await applyTimesheets(db, x);
  console.log(`Synced to ${remote ? "remote DB" : url} (batch ${id}).`);
}

if (process.argv[1]?.endsWith("sync-timesheets.ts")) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
