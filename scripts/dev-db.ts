/**
 * Local SQLite setup: applies drizzle migrations and loads a SYNTHETIC org
 * (fake names, example.test emails, no compensation data of any kind).
 * Usage: npm run db:local   (TURSO_DATABASE_URL defaults to file:./local-dev.db)
 * Also imported by tests/ to build throwaway databases.
 */
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "../src/db/schema";

export function openDb(url: string, authToken?: string) {
  return drizzle(createClient({ url, authToken }), { schema });
}
type Db = ReturnType<typeof openDb>;

export async function migrateDb(db: Db) {
  await migrate(db, { migrationsFolder: "./drizzle" });
}

const E = (id: string, name: string, du = "Platform") => ({
  employeeId: id,
  canonicalName: name,
  email: `${name.toLowerCase().replace(/\s+/g, ".")}@example.test`,
  designation: null,
  du,
  account: null,
  status: "active",
});

/*
 * Org (current lines):
 *   E001 Asha Rao  (du_head)
 *   ├─ E002 Ben Shah (manager)
 *   │   ├─ E003 Chitra Iyer (lead) ── leads E004 Dan Roy, E005 Eli Das
 *   │   └─ E006 Dev Menon (manager) ── E007 Farah Khan
 *   ├─ E009 Gita Nair (employee, outside Ben's tree)
 *   └─ E008 Ira Admin (admin)
 * E005 moved from Gita's team to Chitra's on 2025-01-01 (history row kept).
 * A future-dated row moves Dan to Gita on 2999-01-01 and must NOT apply yet.
 */
export async function seedSynthetic(db: Db) {
  const { employees, reportingLines, projects, assignments, userRoles, taskEntries } = schema;
  await db.insert(employees).values([
    E("E001", "Asha Rao"), E("E002", "Ben Shah"), E("E003", "Chitra Iyer"),
    E("E004", "Dan Roy"), E("E005", "Eli Das"), E("E006", "Dev Menon"),
    E("E007", "Farah Khan"), E("E008", "Ira Admin"), E("E009", "Gita Nair"),
  ]);
  const L = (e: string, m: string | null, l: string | null, from: string) => ({
    employeeId: e, managerId: m, leadId: l, effectiveFrom: from,
  });
  await db.insert(reportingLines).values([
    L("E001", null, null, "2020-01-01"),
    L("E002", "E001", null, "2020-01-01"),
    L("E003", "E002", null, "2020-01-01"),
    L("E004", "E002", "E003", "2020-01-01"),
    L("E004", "E009", null, "2999-01-01"), // future: not in force
    L("E005", "E009", null, "2020-01-01"), // history
    L("E005", "E002", "E003", "2025-01-01"),
    L("E006", "E002", null, "2020-01-01"),
    L("E007", "E006", null, "2020-01-01"),
    L("E008", "E001", null, "2020-01-01"),
    L("E009", "E001", null, "2020-01-01"),
  ]);
  await db.insert(projects).values([
    { projectId: "P1", name: "Atlas", account: null, status: "active" },
    { projectId: "P2", name: "Beacon", account: null, status: "active" },
  ]);
  await db.insert(assignments).values(
    ["E001", "E002", "E003", "E004", "E005", "E006", "E007"].map((e) => ({
      employeeId: e, projectId: "P1", role: null, startDate: "2020-01-01", endDate: null,
    })).concat([{ employeeId: "E009", projectId: "P2", role: null, startDate: "2020-01-01", endDate: null }]),
  );
  await db.insert(userRoles).values([
    ["E001", "du_head"], ["E002", "manager"], ["E003", "lead"], ["E004", "employee"],
    ["E005", "employee"], ["E006", "manager"], ["E007", "employee"], ["E008", "admin"],
    ["E009", "employee"],
  ].map(([employeeId, role]) => ({ employeeId, role: role as schema.UserRole, grantedBy: "seed" })));
  await db.insert(taskEntries).values(
    ["E001", "E002", "E003", "E004", "E005", "E006", "E007", "E009"].map((e, i) => ({
      id: `seed-${e}`,
      employeeId: e,
      projectId: e === "E009" ? "P2" : "P1",
      workDate: "2026-01-05",
      description: `Synthetic entry ${i + 1}`,
      hours: 6 + (i % 3),
      source: "manual" as const,
      status: "submitted" as const,
    })),
  );
}

// CLI: `tsx scripts/dev-db.ts`
async function main() {
  const url = process.env.TURSO_DATABASE_URL ?? "file:./local-dev.db";
  if (!url.startsWith("file:")) {
    console.error("Refusing to seed a non-local database:", url);
    process.exit(1);
  }
  const db = openDb(url);
  await migrateDb(db);
  const existing = await db.select().from(schema.employees).limit(1);
  if (existing.length === 0) await seedSynthetic(db);
  console.log(`Local DB ready at ${url}.`);
  console.log("Try DEV_AUTH_EMAIL=ben.shah@example.test (manager), dan.roy@example.test (employee), asha.rao@example.test (du_head), ira.admin@example.test (admin)");
}
if (process.argv[1]?.endsWith("dev-db.ts")) void main();
