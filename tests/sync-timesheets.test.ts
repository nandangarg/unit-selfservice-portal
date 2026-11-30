import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeAll, describe, expect, it } from "vitest";
import { migrateDb, openDb, seedSynthetic } from "../scripts/dev-db";
import { pullProfiles } from "../scripts/pull-profile";
import { applyTimesheets, extractTimesheets, TS_QUERIES } from "../scripts/sync-timesheets";
import { assertQueriesClean } from "../scripts/sync-reference";

const dir = mkdtempSync(join(tmpdir(), "ts-"));

function fakeGpFile() {
  const path = join(dir, "gp.db");
  const gp = new DatabaseSync(path);
  gp.exec(`
    CREATE TABLE employees (employee_id INTEGER PRIMARY KEY, employee_name TEXT, ctc_inr_yearly REAL);
    CREATE TABLE team_daily (id INTEGER PRIMARY KEY, employee_id INT, date TEXT, entry TEXT, hours REAL, day_type TEXT,
      client_hours REAL, project_id INT, unity_hours REAL, reported_hours REAL, accion_id TEXT);
    CREATE TABLE attendance_daily (id INTEGER PRIMARY KEY, employee_id INT, date TEXT, wfo_hours REAL, data_source TEXT);
    INSERT INTO employees VALUES (4,'Dan',424242),(5,'Eli',424242);
    -- entry/hours/reported_hours carry sentinel text/values that must never reach the portal
    INSERT INTO team_daily VALUES
      (1,4,'2026-01-05','SECRET-TASK-TEXT',737373,'WORK',NULL,9,8,919191,'A4'),
      (2,4,'2026-01-05','SECRET-TASK-TEXT',737373,'WORK',2,9,NULL,919191,'A4'),
      (3,4,'2026-01-06','x',1,'PLANNED_LEAVE',NULL,9,NULL,NULL,'A4'),
      (4,999,'2026-01-06','x',1,'WORK',NULL,9,8,NULL,'A?'),
      (5,5,'06/01/2026','x',1,'WORK',NULL,9,8,NULL,'A5');
    INSERT INTO attendance_daily VALUES (1,4,'2026-01-05',7.5,'x'),(2,5,'2026-01-05',6,'x'),(3,998,'2026-01-05',6,'x');
  `);
  gp.close();
  return path;
}

let db: ReturnType<typeof openDb>;
const q = async (sql: string) => (await db.$client.execute(sql)).rows;

beforeAll(async () => {
  db = openDb(`file:${join(dir, "p.db")}`);
  await migrateDb(db);
  await seedSynthetic(db); // portal ids E001..E009, so GP ids '4','5' are unknown -> add them
  await db.$client.execute("insert into employees (employee_id, canonical_name, email) values ('4','Dan','d4@example.test'),('5','Eli','e5@example.test')");
});

describe("timesheet sync", () => {
  it("allowlist is clean", () => expect(() => assertQueriesClean(TS_QUERIES)).not.toThrow());

  it("copies only needed columns, for known employees with valid dates; replaces on re-run", async () => {
    const gp = new DatabaseSync(fakeGpFile(), { readOnly: true });
    const x = extractTimesheets(gp, new Set(["4", "5"]));
    gp.close();
    expect(x.stats).toMatchObject({ timesheet_rows: 3, attendance_rows: 2, skipped_unknown_employee: 2, skipped_bad_date: 1 });
    await applyTimesheets(db, x);
    await applyTimesheets(db, x);
    expect((await q("select count(*) c from timesheet_days"))[0].c).toBe(3);
    expect((await q("select count(*) c from attendance_days"))[0].c).toBe(2);
    expect((await db.$client.execute("PRAGMA foreign_key_check")).rows).toHaveLength(0);
    const dump = JSON.stringify([await q("select * from timesheet_days"), await q("select * from attendance_days")]);
    for (const s of ["SECRET-TASK-TEXT", "737373", "919191", "424242"]) expect(dump).not.toContain(s);
  });
});

describe("profile pull-back to GP", () => {
  it("backs up, adds the phone column, copies pending phones, and is idempotent", async () => {
    const gpPath = join(dir, "gp.db");
    await db.$client.execute("insert into employee_profiles (employee_id, phone, updated_by) values ('4','+91 98765 43210','4')");
    const backup = join(dir, "backup.db");
    const r = await pullProfiles(db, gpPath, { backupTo: backup });
    expect(r).toMatchObject({ pending: 1, applied: 1, addedColumn: true });
    expect(existsSync(backup)).toBe(true);
    const gp = new DatabaseSync(gpPath, { readOnly: true });
    expect((gp.prepare("select phone from employees where employee_id=4").get() as { phone: string }).phone).toBe("+91 98765 43210");
    gp.close();
    const bk = new DatabaseSync(backup, { readOnly: true });
    expect((bk.prepare("PRAGMA table_info(employees)").all() as { name: string }[]).some((c) => c.name === "phone")).toBe(false);
    bk.close();
    expect((await q("select sync_batch_id from employee_profiles where employee_id='4'"))[0].sync_batch_id).not.toBeNull();
    const again = await pullProfiles(db, gpPath, { backupTo: join(dir, "backup2.db") });
    expect(again).toMatchObject({ pending: 0, applied: 0, addedColumn: false, backup: null });
  });
});
