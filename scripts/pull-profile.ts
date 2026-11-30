/**
 * Portal -> local: copies self-entered profile data (phone) into the local GP SQLite `employees.phone`.
 * Adds the column if missing. Before ANY change to the GP db it writes a consistent backup copy
 * (VACUUM INTO) into the GP backups folder, following GP's own naming convention.
 *
 *   GP_DB_PATH=/path/to/projects.db TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... \
 *     npm run pull:profile -- [--dry-run] [--yes]
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { eq, isNull } from "drizzle-orm";
import { employeeProfiles, syncBatches } from "../src/db/schema";
import { migrateDb, openDb } from "./dev-db";

type Db = ReturnType<typeof openDb>;

function backupPath(gpPath: string) {
  const dir = join(dirname(gpPath), "..", "backups");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "_").slice(0, 15);
  return join(existsSync(dir) ? dir : dirname(gpPath), `projects_${stamp}_before_portal_phone.db`);
}

export async function pullProfiles(
  db: Db,
  gpPath: string,
  opts: { dryRun?: boolean; backupTo?: string } = {},
): Promise<{ pending: number; applied: number; addedColumn: boolean; backup: string | null }> {
  const pending = await db.select().from(employeeProfiles).where(isNull(employeeProfiles.syncBatchId));
  const gp = new DatabaseSync(gpPath);
  try {
    const cols = (gp.prepare("PRAGMA table_info(employees)").all() as { name: string }[]).map((c) => c.name);
    const needColumn = !cols.includes("phone");
    if (opts.dryRun) return { pending: pending.length, applied: 0, addedColumn: needColumn, backup: null };

    let backup: string | null = null;
    if (needColumn || pending.length > 0) {
      backup = opts.backupTo ?? backupPath(gpPath);
      gp.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
    }
    if (needColumn) gp.exec("ALTER TABLE employees ADD COLUMN phone TEXT");

    const batchId = crypto.randomUUID();
    let applied = 0;
    if (pending.length > 0) {
      await db.insert(syncBatches).values({ batchId, direction: "pull" });
      const upd = gp.prepare("UPDATE employees SET phone = ? WHERE employee_id = ?");
      gp.exec("BEGIN");
      try {
        for (const p of pending) applied += Number(upd.run(p.phone, Number(p.employeeId)).changes);
        gp.exec("COMMIT");
      } catch (e) {
        gp.exec("ROLLBACK");
        throw e;
      }
      for (const p of pending) {
        await db.update(employeeProfiles).set({ syncBatchId: batchId }).where(eq(employeeProfiles.employeeId, p.employeeId));
      }
      await db.update(syncBatches).set({ completedAt: new Date().toISOString(), rowCount: applied }).where(eq(syncBatches.batchId, batchId));
    }
    return { pending: pending.length, applied, addedColumn: needColumn, backup };
  } finally {
    gp.close();
  }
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
  const r = await pullProfiles(db, gpPath, { dryRun: dry });
  console.log(JSON.stringify({ ...r, backup: r.backup ? "written" : null }));
  if (r.backup) console.log(`GP backup: ${r.backup}`);
}

if (process.argv[1]?.endsWith("pull-profile.ts")) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
