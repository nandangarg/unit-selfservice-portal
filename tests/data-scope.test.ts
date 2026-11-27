import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { migrateDb, openDb, seedSynthetic } from "../scripts/dev-db";
import type { Role, Session } from "../src/lib/data/types";

const url = `file:${join(mkdtempSync(join(tmpdir(), "portal-")), "t.db")}`;
process.env.TURSO_DATABASE_URL = url; // read by @/db at import time

const S = (employeeId: string, role: Role): Session => ({ employeeId, role, name: employeeId });

let tasks: typeof import("../src/lib/data/tasks");
let sessions: typeof import("../src/lib/data/session");
let rawDb: ReturnType<typeof openDb>;

beforeAll(async () => {
  rawDb = openDb(url);
  await migrateDb(rawDb);
  await seedSynthetic(rawDb);
  tasks = await import("../src/lib/data/tasks");
  sessions = await import("../src/lib/data/session");
});

const owners = async (s: Session) =>
  (await tasks.listTaskEntries(s)).map((r) => r.employeeId).sort();

describe("role scoping", () => {
  it("employee sees only self", async () => {
    expect(await owners(S("E004", "employee"))).toEqual(["E004"]);
  });

  it("lead sees self + current direct reports only", async () => {
    expect(await owners(S("E003", "lead"))).toEqual(["E003", "E004", "E005"]);
  });

  it("manager sees lead scope + transitive subtree, not outsiders", async () => {
    const seen = await owners(S("E002", "manager"));
    expect(seen).toEqual(["E002", "E003", "E004", "E005", "E006", "E007"]);
    expect(seen).not.toContain("E009");
  });

  it("sub-manager sees only their own subtree", async () => {
    expect(await owners(S("E006", "manager"))).toEqual(["E006", "E007"]);
  });

  it("future-dated and historical reporting lines do not apply", async () => {
    // Gita (E009) manages nobody today: Dan's move is 2999, Eli's old line was superseded.
    expect(await owners(S("E009", "employee"))).toEqual(["E009"]);
    expect(await owners(S("E009", "manager"))).toEqual(["E009"]);
  });

  it("du_head sees everyone", async () => {
    expect((await owners(S("E001", "du_head"))).length).toBe(8);
  });

  it("admin sees everyone", async () => {
    expect((await owners(S("E008", "admin"))).length).toBe(8);
  });

  it("an unknown role is denied", async () => {
    expect(await owners(S("E001", "root" as Role))).toEqual([]);
  });
});

describe("createTaskEntry", () => {
  const input = { projectId: "P1", workDate: "2026-02-02", hours: 4, description: "Work" };

  it("writes the entry for the session employee and an audit row atomically", async () => {
    const { id } = await tasks.createTaskEntry(S("E004", "employee"), input);
    const rows = await tasks.listTaskEntries(S("E004", "employee"));
    expect(rows.find((r) => r.id === id)?.employeeId).toBe("E004");
    const audit = await rawDb.query.auditLog.findMany();
    const a = audit.find((x) => x.entityId === id);
    expect(a).toMatchObject({ actorId: "E004", action: "task.create", entity: "task_entries" });
    expect(a?.detailJson).not.toContain("Work"); // no free text in audit detail
  });

  it("rejects a project the employee is not assigned to", async () => {
    await expect(
      tasks.createTaskEntry(S("E004", "employee"), { ...input, projectId: "P2" }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("rejects an unassigned project, bad hours and bad dates", async () => {
    // admin may log time, but only on projects they are assigned to (E008 has none)
    await expect(tasks.createTaskEntry(S("E008", "admin"), input)).rejects.toMatchObject({ code: "forbidden" });
    for (const hours of [0, -1, 24.5, NaN]) {
      await expect(tasks.createTaskEntry(S("E004", "employee"), { ...input, hours })).rejects.toMatchObject({ code: "invalid" });
    }
    await expect(
      tasks.createTaskEntry(S("E004", "employee"), { ...input, workDate: "02/02/2026" }),
    ).rejects.toMatchObject({ code: "invalid" });
  });

  it("warns when the daily total exceeds 12h", async () => {
    const d = { ...input, workDate: "2026-03-03" };
    await tasks.createTaskEntry(S("E005", "employee"), { ...d, hours: 8 });
    const res = await tasks.createTaskEntry(S("E005", "employee"), { ...d, hours: 6 });
    expect(res.warning).toMatch(/14h/);
  });
});

describe("resolveSessionByEmail", () => {
  it("resolves case-insensitively and fails closed", async () => {
    expect(await sessions.resolveSessionByEmail("BEN.SHAH@example.test")).toMatchObject({
      employeeId: "E002",
      role: "manager",
    });
    expect(await sessions.resolveSessionByEmail("nobody@example.test")).toBeNull();
  });

  it("denies inactive employees and employees without a role", async () => {
    const { employees, userRoles } = await import("../src/db/schema");
    const { eq } = await import("drizzle-orm");
    await rawDb.update(employees).set({ status: "inactive" }).where(eq(employees.employeeId, "E007"));
    expect(await sessions.resolveSessionByEmail("farah.khan@example.test")).toBeNull();
    await rawDb.delete(userRoles).where(eq(userRoles.employeeId, "E009"));
    expect(await sessions.resolveSessionByEmail("gita.nair@example.test")).toBeNull();
  });
});
