import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { migrateDb, openDb, seedSynthetic } from "../scripts/dev-db";
import type { Role, Session } from "../src/lib/data/types";

const url = `file:${join(mkdtempSync(join(tmpdir(), "roles-")), "t.db")}`;
process.env.TURSO_DATABASE_URL = url;
const S = (employeeId: string, role: Role): Session => ({ employeeId, role, name: employeeId });
let roles: typeof import("../src/lib/data/roles");
let raw: ReturnType<typeof openDb>;
const roleOf = async (id: string) =>
  (await raw.$client.execute({ sql: "select role from user_roles where employee_id=?", args: [id] })).rows[0]?.role ?? null;

beforeAll(async () => {
  raw = openDb(url);
  await migrateDb(raw);
  await seedSynthetic(raw);
  roles = await import("../src/lib/data/roles");
});

describe("role management", () => {
  const admin = S("E008", "admin");

  it("is admin-only", async () => {
    for (const r of ["du_head", "manager", "lead", "employee"] as Role[]) {
      await expect(roles.listEmployeeRoles(S("E001", r))).rejects.toMatchObject({ code: "forbidden" });
      await expect(roles.setUserRole(S("E001", r), "E004", "lead")).rejects.toMatchObject({ code: "forbidden" });
    }
  });

  it("lists employees with their role and supports search", async () => {
    const all = await roles.listEmployeeRoles(admin);
    expect(all.length).toBe(9);
    const hit = await roles.listEmployeeRoles(admin, { q: "ben.shah" });
    expect(hit.map((r) => r.employeeId)).toEqual(["E002"]);
    expect(hit[0].role).toBe("manager");
  });

  it("grants, changes and revokes with an audit row each time", async () => {
    await roles.setUserRole(admin, "E004", "lead");
    expect(await roleOf("E004")).toBe("lead");
    await roles.setUserRole(admin, "E004", "manager");
    expect(await roleOf("E004")).toBe("manager");
    await roles.setUserRole(admin, "E004", null);
    expect(await roleOf("E004")).toBeNull();
    const audit = (await raw.$client.execute("select action from audit_log where entity_id='E004' order by at, rowid")).rows.map((r) => r.action);
    expect(audit).toEqual(["role.grant", "role.grant", "role.revoke"]);
  });

  it("is a no-op (no audit) when the role is unchanged", async () => {
    await roles.setUserRole(admin, "E005", "employee");
    const n = (await raw.$client.execute("select count(*) c from audit_log where entity_id='E005'")).rows[0].c;
    expect(Number(n)).toBe(0);
  });

  it("blocks self-change, unknown roles, unknown and inactive employees", async () => {
    await expect(roles.setUserRole(admin, "E008", "employee")).rejects.toMatchObject({ code: "forbidden" });
    await expect(roles.setUserRole(admin, "E004", "root" as Role)).rejects.toMatchObject({ code: "invalid" });
    await expect(roles.setUserRole(admin, "NOPE", "lead")).rejects.toMatchObject({ code: "not_found" });
    await raw.$client.execute("update employees set status='inactive' where employee_id='E007'");
    await expect(roles.setUserRole(admin, "E007", "lead")).rejects.toMatchObject({ code: "invalid" });
  });
});
