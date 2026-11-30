import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { migrateDb, openDb, seedSynthetic } from "../scripts/dev-db";
import type { Role, Session } from "../src/lib/data/types";

const url = `file:${join(mkdtempSync(join(tmpdir(), "review-")), "t.db")}`;
process.env.TURSO_DATABASE_URL = url;
const S = (employeeId: string, role: Role): Session => ({ employeeId, role, name: employeeId });
let scopes: typeof import("../src/lib/data/scopes");
let review: typeof import("../src/lib/data/review");
let tasks: typeof import("../src/lib/data/tasks");
let raw: ReturnType<typeof openDb>;
const q = async (sql: string, args: (string | number)[] = []) => (await raw.$client.execute({ sql, args })).rows;

const admin = S("E008", "admin");
const asha = S("E001", "du_head");
const ben = S("E002", "manager"); // becomes DM of account Acme

beforeAll(async () => {
  raw = openDb(url);
  await migrateDb(raw);
  await seedSynthetic(raw);
  await q("update employees set account='Acme' where employee_id in ('E004','E005','E007')");
  await q("update employees set account='Zed' where employee_id='E009'");
  await q("update projects set account='Acme' where project_id='P1'");
  await q("update projects set account='Zed' where project_id='P2'");
  scopes = await import("../src/lib/data/scopes");
  review = await import("../src/lib/data/review");
  tasks = await import("../src/lib/data/tasks");
});

describe("delivery scopes (admin managed)", () => {
  it("only admins manage scopes", async () => {
    await expect(scopes.addDeliveryScope(ben, "ben.shah@example.test", "account:Acme")).rejects.toMatchObject({ code: "forbidden" });
    await expect(scopes.listDeliveryScopes(asha)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("adds a scope, audits it, and rejects unknown targets", async () => {
    expect(await review.canReview(ben)).toBe(false);
    await scopes.addDeliveryScope(admin, "ben.shah@example.test", "account:Acme");
    expect(await review.canReview(ben)).toBe(true);
    expect((await q("select count(*) c from audit_log where action='scope.add'"))[0].c).toBe(1);
    await expect(scopes.addDeliveryScope(admin, "nobody@example.test", "account:Acme")).rejects.toMatchObject({ code: "not_found" });
    await expect(scopes.addDeliveryScope(admin, "ben.shah@example.test", "account:Nope")).rejects.toMatchObject({ code: "invalid" });
    await expect(scopes.addDeliveryScope(admin, "ben.shah@example.test", "stream:NOPE")).rejects.toMatchObject({ code: "invalid" });
  });

  it("grants manager to a DM that has no role yet", async () => {
    await q("delete from user_roles where employee_id='E003'");
    await scopes.addDeliveryScope(admin, "chitra.iyer@example.test", "stream:P2");
    expect((await q("select role from user_roles where employee_id='E003'"))[0].role).toBe("manager");
  });
});

describe("review scope", () => {
  it("DM sees only people in their account; others are denied", async () => {
    const ids = (await review.listReviewQueue(ben)).map((r) => r.employeeId).sort();
    expect(ids).toEqual(["E004", "E005", "E007"]);
    await expect(review.listReviewQueue(S("E004", "employee"))).rejects.toMatchObject({ code: "forbidden" });
  });

  it("stream scopes use assignments; admin and du_head see everyone active", async () => {
    expect((await review.listReviewQueue(S("E003", "manager"))).map((r) => r.employeeId)).toEqual(["E009"]);
    expect((await review.listReviewQueue(admin)).length).toBe(9);
    expect((await review.listReviewQueue(asha)).length).toBe(9);
  });

  it("a scope exposes time entries only for its own people, not other accounts", async () => {
    const owners = (await tasks.listTaskEntries(ben)).map((r) => r.employeeId);
    expect(owners).not.toContain("E009");
  });
});

describe("validation", () => {
  it("confirms, flags (comment required), keeps history and updates the summary", async () => {
    await review.validateEmployee(ben, "E004", "confirmed");
    await expect(review.validateEmployee(ben, "E005", "flagged")).rejects.toMatchObject({ code: "invalid" });
    await review.validateEmployee(ben, "E005", "flagged", "Wrong manager");
    await review.validateEmployee(ben, "E004", "flagged", "Changed my mind");
    const queue = Object.fromEntries((await review.listReviewQueue(ben)).map((r) => [r.employeeId, r.lastStatus]));
    expect(queue).toEqual({ E004: "flagged", E005: "flagged", E007: null });
    expect(Number((await q("select count(*) c from data_validations where employee_id='E004'"))[0].c)).toBe(2);
    expect(await review.reviewSummary(ben)).toMatchObject({ total: 3, flagged: 2, confirmed: 0, pending: 1 });
    expect((await review.listReviewQueue(ben, { status: "pending" })).map((r) => r.employeeId)).toEqual(["E007"]);
  });

  it("queue rows carry each person's OWN details (regression: correlated subqueries matched every row)", async () => {
    const by = Object.fromEntries((await review.listReviewQueue(ben)).map((r) => [r.employeeId, r]));
    expect(by.E004).toMatchObject({ streams: "Atlas", managerName: "Ben Shah", lastComment: "Changed my mind", pending: 0 });
    expect(by.E005).toMatchObject({ lastComment: "Wrong manager" });
    expect(by.E007).toMatchObject({ streams: "Atlas", managerName: "Dev Menon", lastStatus: null, lastComment: null, lastAt: null });
  });

  it("cannot validate someone outside the scope", async () => {
    await expect(review.validateEmployee(ben, "E009", "confirmed")).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("corrections", () => {
  it("validates proposals, and does not change data while pending", async () => {
    await expect(review.proposeCorrection(ben, "E009", "designation", "X")).rejects.toMatchObject({ code: "forbidden" });
    await expect(review.proposeCorrection(ben, "E005", "manager", "nobody@example.test")).rejects.toMatchObject({ code: "invalid" });
    await expect(review.proposeCorrection(ben, "E005", "manager", "ben.shah@example.test")).rejects.toMatchObject({ code: "invalid" }); // already current
    await expect(review.proposeCorrection(ben, "E005", "account", "Nope")).rejects.toMatchObject({ code: "invalid" });
    await expect(review.proposeCorrection(ben, "E005", "assignment_add", "Atlas")).rejects.toMatchObject({ code: "invalid" }); // already assigned
    await expect(review.proposeCorrection(ben, "E005", "assignment_remove", "Beacon")).rejects.toMatchObject({ code: "invalid" }); // not assigned
    await review.proposeCorrection(ben, "E005", "manager", "dev.menon@example.test", "Eli sits with Dev");
    await review.proposeCorrection(ben, "E005", "designation", "Senior Engineer");
    await review.proposeCorrection(ben, "E005", "assignment_add", "Beacon");
    await expect(review.proposeCorrection(ben, "E005", "designation", "Senior Engineer")).rejects.toMatchObject({ code: "invalid" }); // dup pending
    expect((await q("select designation from employees where employee_id='E005'"))[0].designation).toBeNull();
    expect((await q("select count(*) c from reporting_lines where employee_id='E005' and source='portal'"))[0].c).toBe(0);
    expect((await review.listCorrections(ben)).length).toBe(3);
    const by = Object.fromEntries((await review.listReviewQueue(ben)).map((r) => [r.employeeId, r.pending]));
    expect(by).toMatchObject({ E005: 3, E004: 0, E007: 0 }); // pending counts are per person
  });

  it("only admin/du_head decide, never their own proposal", async () => {
    const pending = await review.listCorrections(admin);
    const mgr = pending.find((c) => c.field === "manager")!;
    await expect(review.decideCorrection(ben, mgr.id, "approve")).rejects.toMatchObject({ code: "forbidden" });
    await review.proposeCorrection(admin, "E004", "designation", "Staff Engineer");
    const own = (await review.listCorrections(admin)).find((c) => c.field === "designation" && c.proposedBy === "Ira Admin")!;
    await expect(review.decideCorrection(admin, own.id, "approve")).rejects.toMatchObject({ code: "forbidden" });
  });

  it("approval applies the change (and moves scope), rejection does not", async () => {
    const list = await review.listCorrections(asha);
    const by = (f: string) => list.find((c) => c.field === f && c.employeeName === "Eli Das")!;
    await review.decideCorrection(asha, by("manager").id, "approve", "ok");
    await review.decideCorrection(asha, by("designation").id, "approve");
    await review.decideCorrection(asha, by("assignment_add").id, "reject", "not needed");
    expect((await q("select designation from employees where employee_id='E005'"))[0].designation).toBe("Senior Engineer");
    expect((await q("select count(*) c from assignments where employee_id='E005' and project_id='P2'"))[0].c).toBe(0);
    // Eli now reports to Dev (E006): Dev's scope includes him, Ben's subtree still does via lead line only
    const devSees = (await tasks.listTaskEntries(S("E006", "manager"))).map((r) => r.employeeId);
    expect(devSees).toContain("E005");
    await expect(review.decideCorrection(asha, by("manager").id, "approve")).rejects.toMatchObject({ code: "invalid" }); // already decided
    const actions = (await q("select action from audit_log where action like 'correction.%'")).map((r) => r.action);
    expect(actions.filter((a) => a === "correction.approve")).toHaveLength(2);
    expect(actions).toContain("correction.reject");
  });

  it("assignment_add / remove approvals change assignments", async () => {
    await review.proposeCorrection(ben, "E007", "assignment_add", "Beacon");
    await review.proposeCorrection(ben, "E007", "assignment_remove", "P1");
    for (const c of await review.listCorrections(asha)) await review.decideCorrection(asha, c.id, "approve");
    const rows = await q("select project_id, source from assignments where employee_id='E007' order by project_id");
    expect(rows).toEqual([expect.objectContaining({ project_id: "P2", source: "portal" })]);
  });
});
