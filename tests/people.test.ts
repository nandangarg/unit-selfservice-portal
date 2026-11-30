import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { migrateDb, openDb, seedSynthetic } from "../scripts/dev-db";
import type { Role, Session } from "../src/lib/data/types";

const url = `file:${join(mkdtempSync(join(tmpdir(), "people-")), "t.db")}`;
process.env.TURSO_DATABASE_URL = url;
const S = (employeeId: string, role: Role): Session => ({ employeeId, role, name: employeeId });
let people: typeof import("../src/lib/data/people");
let scopes: typeof import("../src/lib/data/scopes");
let tasks: typeof import("../src/lib/data/tasks");
let raw: ReturnType<typeof openDb>;
const q = async (sql: string, args: (string | number)[] = []) => (await raw.$client.execute({ sql, args })).rows;

const admin = S("E008", "admin");
const asha = S("E001", "du_head");
const ben = S("E002", "manager"); // RM, no delivery scope
const dan = S("E004", "employee");
const chitra = S("E003", "lead"); // becomes DM of stream P2

beforeAll(async () => {
  raw = openDb(url);
  await migrateDb(raw);
  await seedSynthetic(raw);
  await q("update employees set account='Acme', base_location='Pune', work_location='Pune - SB road', billing_type='T&M' where employee_id in ('E004','E005','E007')");
  await q("update employees set account='Zed', base_location='Mumbai', work_location='Mumbai', billing_type='Fixed' where employee_id='E009'");
  await q("update projects set account='Zed' where project_id='P2'");
  people = await import("../src/lib/data/people");
  scopes = await import("../src/lib/data/scopes");
  tasks = await import("../src/lib/data/tasks");
});

describe("delivery managers see data across their hierarchy", () => {
  it("a stream DM sees time entries of people in the stream (and only after being given the scope)", async () => {
    expect((await tasks.listTaskEntries(chitra)).map((r) => r.employeeId)).not.toContain("E009");
    await scopes.addDeliveryScope(admin, "chitra.iyer@example.test", "stream:P2");
    expect((await tasks.listTaskEntries(chitra)).map((r) => r.employeeId)).toContain("E009");
  });
});

describe("team table", () => {
  const ids = async (s: Session, f = {}) => (await people.listTeam(s, f)).map((r) => r.employeeId).sort();

  it("shows only people in the viewer's hierarchy", async () => {
    expect(await ids(dan)).toEqual(["E004"]);
    expect(await ids(ben)).toEqual(["E002", "E003", "E004", "E005", "E006", "E007"]);
    expect(await ids(chitra)).toEqual(["E003", "E004", "E005", "E009"]); // lead line + DM stream
    expect((await ids(asha)).length).toBe(9);
    expect((await ids(admin)).length).toBe(9);
  });

  it("filters by search, account, manager, stream and status", async () => {
    expect(await ids(asha, { q: "farah" })).toEqual(["E007"]);
    expect(await ids(asha, { account: "Zed" })).toEqual(["E009"]);
    expect(await ids(asha, { manager: "E006" })).toEqual(["E007"]);
    expect(await ids(asha, { stream: "P2" })).toEqual(["E009"]);
    await q("update employees set status='inactive' where employee_id='E007'");
    expect((await ids(asha)).includes("E007")).toBe(false);
    expect(await ids(asha, { status: "inactive" })).toEqual(["E007"]);
    expect((await ids(asha, { status: "all" })).length).toBe(9);
    await q("update employees set status='active' where employee_id='E007'");
  });

  it("shows each person's OWN projects and manager (regression: correlated subqueries matched every row)", async () => {
    const by = Object.fromEntries((await people.listTeam(asha)).map((r) => [r.employeeId, r]));
    expect(by.E004).toMatchObject({ streams: "Atlas", managerName: "Ben Shah" });
    expect(by.E009).toMatchObject({ streams: "Beacon", managerName: "Asha Rao" });
    expect(by.E008.streams).toBeNull(); // admin has no assignment
    expect(by.E001.managerName).toBeNull();
  });

  it("returns locations and hides billing type below DM", async () => {
    const forBen = (await people.listTeam(ben)).find((r) => r.employeeId === "E004")!;
    expect(forBen).toMatchObject({ baseLocation: "Pune", workLocation: "Pune - SB road", billingType: null });
    const forAsha = (await people.listTeam(asha)).find((r) => r.employeeId === "E004")!;
    expect(forAsha.billingType).toBe("T&M");
    const forDm = (await people.listTeam(chitra)).find((r) => r.employeeId === "E009")!;
    expect(forDm.billingType).toBe("Fixed");
    // a non-DM cannot filter by billing type either
    expect((await people.listTeam(ben, { billing: "Fixed" })).length).toBe(6);
    expect((await people.listTeam(asha, { billing: "Fixed" })).map((r) => r.employeeId)).toEqual(["E009"]);
  });

  it("filter options come only from visible people", async () => {
    const o = await people.teamFilterOptions(ben);
    expect(o.accounts).toEqual(["Acme"]);
    expect(o.billing).toEqual([]);
    expect(o.managers.map((m) => m.id).sort()).toEqual(["E001", "E002", "E006"]); // managers of visible people, incl. Ben's own
    const all = await people.teamFilterOptions(asha);
    expect(all.accounts).toEqual(["Acme", "Zed"]);
    expect(all.billing).toEqual(["Fixed", "T&M"]);
  });
});

describe("profile", () => {
  it("is limited to the hierarchy", async () => {
    await expect(people.getProfile(dan, "E009")).rejects.toMatchObject({ code: "forbidden" });
    await expect(people.getProfile(ben, "E009")).rejects.toMatchObject({ code: "forbidden" });
    await expect(people.getProfile(dan, "E004")).resolves.toMatchObject({ isSelf: true });
  });

  it("shows reporting manager, delivery managers, streams and locations; billing only for DM+", async () => {
    const p = await people.getProfile(asha, "E009");
    expect(p).toMatchObject({ name: "Gita Nair", workLocation: "Mumbai", billingType: "Fixed" });
    expect(p.deliveryManagers.map((d) => d.id)).toEqual(["E003"]); // owner of stream P2
    expect(p.streams.map((s) => s.name)).toEqual(["Beacon"]);
    expect(p.reportingManager?.id).toBe("E001");
    expect((await people.getProfile(dan, "E004")).billingType).toBeNull();
  });
});

describe("phone", () => {
  it("lets a person set, change and clear their own phone; audits without the number", async () => {
    await expect(people.setMyPhone(dan, "call me")).rejects.toMatchObject({ code: "invalid" });
    await people.setMyPhone(dan, "+91 98765 43210");
    expect((await people.getProfile(dan, "E004")).phone).toBe("+91 98765 43210");
    expect((await people.getProfile(asha, "E004")).phone).toBe("+91 98765 43210");
    await q("update employee_profiles set sync_batch_id = null"); // nothing pulled yet
    await people.setMyPhone(dan, "9876543210");
    await people.setMyPhone(dan, "");
    expect((await people.getProfile(dan, "E004")).phone).toBeNull();
    const audit = await q("select detail_json from audit_log where action='profile.phone'");
    expect(audit).toHaveLength(3);
    expect(JSON.stringify(audit)).not.toContain("98765");
  });
});

describe("timesheet summary (GP logic)", () => {
  beforeAll(async () => {
    const ins = (id: string, d: string, type: string, u: number | null, c: number | null) =>
      q("insert into timesheet_days (id, employee_id, work_date, day_type, unity_hours, client_hours) values (?, 'E004', ?, ?, ?, ?)", [id, d, type, u as never, c as never]);
    await ins("t1", "2026-01-05", "WORK", 8, null);
    await ins("t2", "2026-01-05", "WORK", 1, 2); // second row same day is summed
    await ins("t3", "2026-01-06", "PLANNED_LEAVE", null, null);
    await ins("t4", "2026-01-07", "HALF_DAY", 4, null);
    await ins("t5", "2026-01-08", "ABSENT", null, null);
    await ins("t6", "2026-02-02", "WORK", 7.5, null);
    await q("insert into attendance_days (id, employee_id, work_date, wfo_hours) values ('a1','E004','2026-01-05',8),('a2','E004','2026-01-06',6)");
  });

  it("matches GP: per-month sums, leave/absent days, WFO average and totals", async () => {
    const r = await people.getTimesheetSummary(dan, "E004", "2026-01", "2026-03");
    expect(r.rows[0]).toEqual({ month: "2026-01", unityHrs: 13, clientHrs: 2, leaveDays: 1.5, abDays: 1, wfoDays: 2, wfoAvgHrs: 7 });
    expect(r.rows[1]).toMatchObject({ month: "2026-02", unityHrs: 7.5, clientHrs: null, leaveDays: 0, abDays: 0, wfoDays: null });
    expect(r.rows[2]).toEqual({ month: "2026-03", unityHrs: null, clientHrs: null, leaveDays: null, abDays: null, wfoDays: null, wfoAvgHrs: null });
    expect(r.total).toEqual({ month: "Total", unityHrs: 20.5, clientHrs: 2, leaveDays: 1.5, abDays: 1, wfoDays: 2, wfoAvgHrs: 7 });
  });

  it("enforces hierarchy and validates the range", async () => {
    await expect(people.getTimesheetSummary(S("E009", "employee"), "E004", "2026-01", "2026-02")).rejects.toMatchObject({ code: "forbidden" });
    await expect(people.getTimesheetSummary(ben, "E004", "2026-02", "2026-01")).rejects.toMatchObject({ code: "invalid" });
    await expect(people.getTimesheetSummary(ben, "E004", "2026-1", "2026-02")).rejects.toMatchObject({ code: "invalid" });
    await expect(people.getTimesheetSummary(ben, "E004", "2020-01", "2026-02")).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("duplicate task entries", () => {
  const e = { projectId: "P1", workDate: "2026-04-01", hours: 3, description: "Standup and review" };

  it("blocks an exactly identical entry, allows near-identical ones, audits once", async () => {
    await tasks.createTaskEntry(dan, e);
    await expect(tasks.createTaskEntry(dan, e)).rejects.toMatchObject({ code: "invalid" });
    await expect(tasks.createTaskEntry(dan, { ...e, description: "  Standup and review  " })).rejects.toMatchObject({ code: "invalid" });
    await tasks.createTaskEntry(dan, { ...e, hours: 2 });
    await tasks.createTaskEntry(dan, { ...e, description: "Standup" });
    await tasks.createTaskEntry(dan, { ...e, workDate: "2026-04-02" });
    const n = async (sql: string) => Number((await q(sql))[0].c);
    expect(await n("select count(*) c from task_entries where employee_id='E004' and work_date='2026-04-01'")).toBe(3);
    expect(await n("select count(*) c from audit_log where action='task.create' and actor_id='E004' and detail_json like '%2026-04-01%'")).toBe(3);
  });

  it("another person may log the same entry", async () => {
    await expect(tasks.createTaskEntry(S("E005", "employee"), e)).resolves.toBeTruthy();
  });
});
