/**
 * Generates contract/portal_schema.json from the Drizzle schema.
 *   npm run contract          write the file
 *   npm run contract:check    fail if the committed file is stale
 * Also fails on sensitive column names and on tables missing a sync direction.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { getTableConfig } from "drizzle-orm/sqlite-core";
import { ALL_TABLES, SYNC_DIRECTION } from "../src/db/schema";

export const SENSITIVE = /ctc|salary|salaries|wage|\brate\b|_rate|rate_|\bgm\b|gm_|_gm|cost|fx|payroll|compensation/i;

export function buildContract() {
  const tables = Object.values(ALL_TABLES).map((t) => {
    const cfg = getTableConfig(t);
    const direction = SYNC_DIRECTION[cfg.name];
    if (!direction) throw new Error(`Table ${cfg.name} missing in SYNC_DIRECTION`);
    for (const name of [cfg.name, ...cfg.columns.map((c) => c.name)]) {
      if (SENSITIVE.test(name)) {
        throw new Error(`Sensitive-looking name "${name}" in table ${cfg.name}`);
      }
    }
    return {
      name: cfg.name,
      direction,
      columns: cfg.columns.map((c) => ({
        name: c.name,
        type: c.getSQLType(),
        notNull: c.notNull,
        primaryKey: c.primary,
      })),
    };
  });
  tables.sort((a, b) => a.name.localeCompare(b.name));
  return { version: 1, tables };
}

const path = resolve(__dirname, "../contract/portal_schema.json");

if (process.argv[1]?.endsWith("gen-contract.ts")) {
  const out = JSON.stringify(buildContract(), null, 2) + "\n";
  if (process.argv.includes("--check")) {
    const current = readFileSync(path, "utf8");
    if (current !== out) {
      console.error("contract/portal_schema.json is stale. Run: npm run contract");
      process.exit(1);
    }
    console.log("contract up to date");
  } else {
    writeFileSync(path, out);
    console.log(`wrote ${path}`);
  }
}
