import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeAll, describe, expect, it } from "vitest";
import { migrateDb, openDb } from "../scripts/dev-db";
import {
  GP_QUERIES, applyReference, assertAllowlistClean, extractReference,
} from "../scripts/sync-reference";
import { SENSITIVE } from "../scripts/gen-contract";

const SENTINELS = ["424242", "737373", "919191"]; // fake compensation values planted in the fake GP db

/** Synthetic GP db: same table/column names as the real one, including compensation columns. */
function fakeGp() {
  const gp = new DatabaseSync(":memory:");
  gp.exec(`
    CREATE TABLE employees (employee_id INTEGER PRIMARY KEY, accion_id TEXT, employee_name TEXT,
      work_email TEXT, designation TEXT, account_id INT, stream_id INT, manager TEXT, is_active INT,
      ctc_inr_yearly REAL, ctc_usd_hourly REAL, current_bill_rate REAL);
    CREATE TABLE employee_aliases (id INTEGER PRIMARY KEY, employee_id INT, alias_name TEXT, is_canonical INT);
    CREATE TABLE accounts (account_id INTEGER PRIMARY KEY, account TEXT, display_name TEXT);
    CREATE TABLE streams (stream_id INTEGER PRIMARY KEY, account_id INT, stream_name TEXT, is_active INT);
    CREATE TABLE employee_secondary_accounts (id INTEGER PRIMARY KEY, employee_id INT, stream_id INT);
    INSERT INTO accounts VALUES (1,'ACME','Acme Corp');
    INSERT INTO streams VALUES (10,1,'Atlas',1),(11,1,'Beacon',0);
    -- 1 boss; 2 reports to 1; 3 reports to 1 (dup email of 4, older & inactive); 4 dup email (kept, active);
    -- 5 no email; 6 reports to 5 (unresolvable manager); 7 reports to itself
    INSERT INTO employees VALUES
     (1,'A100','Boss One','Boss@Example.test','Head',1,10,'',1,424242,737373,919191),
     (2,'A200','Dev Two','dev2@example.test','Eng',1,10,'Boss One (A100)',1,424242,737373,919191),
     (3,'A300','Old Three','three@example.test','Eng',1,NULL,'Boss One (A100)',0,424242,737373,919191),
     (4,'A400','New Three','THREE@example.test','Eng',1,11,'Boss One (A100)',1,424242,737373,919191),
     (5,'A500','No Email','','Eng',1,10,'',1,424242,737373,919191),
     (6,'A600','Orphan Six','six@example.test','Eng',1,NULL,'No Email (A500)',1,424242,737373,919191),
     (7,'A700','Self Seven','seven@example.test','Eng',1,10,'Self Seven (A700)',1,424242,737373,919191);
    INSERT INTO employee_aliases VALUES (1,2,'Developer Two',1);
    INSERT INTO employee_secondary_accounts VALUES (1,2,11),(2,2,10);
  `);
  return gp;
}

let db: ReturnType<typeof openDb>;
const dump = async () => {
  const tables = await db.$client.execute("select name from sqlite_master where type='table'");
  const out: unknown[] = [];
  for (const t of tables.rows) out.push((await db.$client.execute(`select * from "${t.name}"`)).rows);
  return JSON.stringify(out);
};

beforeAll(async () => {
  db = openDb(`file:${join(mkdtempSync(join(tmpdir(), "sync-")), "p.db")}`);
  await migrateDb(db);
  await db.$client.execute("PRAGMA foreign_keys = ON");
});

describe("allowlist", () => {
  it("never selects * or a sensitive column", () => {
    expect(() => assertAllowlistClean()).not.toThrow();
    for (const q of Object.values(GP_QUERIES)) expect(SENSITIVE.test(q.replace(/\bFROM\b[\s\S]*/i, ""))).toBe(false);
  });
});

describe("extractReference + applyReference", () => {
  const x = extractReference(fakeGp());

  it("dedupes by email (active wins, case-insensitive) and skips rows without email", () => {
    expect(x.employees.map((e) => e.employeeId).sort()).toEqual(["1", "2", "4", "6", "7"]);
    expect(x.stats).toMatchObject({ dropped_duplicate_email: 1, skipped_no_email_active: 1 });
    expect(x.employees.find((e) => e.employeeId === "1")?.email).toBe("boss@example.test");
    expect(x.employees.find((e) => e.employeeId === "2")?.canonicalName).toBe("Developer Two");
  });

  it("resolves managers by accion id; unresolved and self become null", () => {
    const m = Object.fromEntries(x.reportingLines.map((l) => [l.employeeId, l.managerId]));
    expect(m).toEqual({ "1": null, "2": "1", "4": "1", "6": null, "7": null });
    expect(x.stats.manager_unresolved).toBe(2);
  });

  it("builds assignments from primary + secondary streams without duplicates", () => {
    const a = x.assignments.map((r) => `${r.employeeId}|${r.projectId}`).sort();
    expect(a).toEqual(["1|10", "2|10", "2|11", "4|11", "7|10"]);
  });

  it("writes to the portal DB with valid foreign keys and no compensation data", async () => {
    await applyReference(db, x);
    const fk = await db.$client.execute("PRAGMA foreign_key_check");
    expect(fk.rows).toHaveLength(0);
    const text = await dump();
    for (const s of SENTINELS) expect(text).not.toContain(s);
  });

  it("is idempotent, keeps portal-owned rows, and marks vanished employees inactive", async () => {
    await db.$client.execute("INSERT INTO employees (employee_id, canonical_name, email, status) VALUES ('99','Gone','gone@example.test','active')");
    await db.$client.execute("INSERT INTO user_roles (employee_id, role, granted_by) VALUES ('99','manager','t')");
    await applyReference(db, x);
    await applyReference(db, x);
    const n = async (q: string) => Number((await db.$client.execute(q)).rows[0][0]);
    expect(await n("select count(*) from employees where employee_id<>'99'")).toBe(5);
    expect(await n("select count(*) from reporting_lines")).toBe(5);
    expect(await n("select count(*) from assignments")).toBe(5);
    expect(await n("select count(*) from employees where employee_id='99' and status='inactive'")).toBe(1);
    expect(await n("select count(*) from user_roles where employee_id='99'")).toBe(1);
    expect(await n("select count(*) from sync_batches where completed_at is not null")).toBe(3);
  });
});
