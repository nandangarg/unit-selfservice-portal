import { describe, expect, it } from "vitest";
import { SENSITIVE, buildContract } from "../scripts/gen-contract";
import { ALL_TABLES, SYNC_DIRECTION } from "../src/db/schema";
import { getTableConfig } from "drizzle-orm/sqlite-core";

describe("schema safety", () => {
  it("has no compensation-like table or column names", () => {
    const { tables } = buildContract();
    for (const t of tables) {
      expect(SENSITIVE.test(t.name), t.name).toBe(false);
      for (const c of t.columns) expect(SENSITIVE.test(c.name), `${t.name}.${c.name}`).toBe(false);
    }
  });

  it("flags sensitive names (detector self-test)", () => {
    for (const n of ["ctc_inr_yearly", "ctc_usd_hourly", "salary", "gm_pct", "inr_usd_rate", "cost"]) {
      expect(SENSITIVE.test(n), n).toBe(true);
    }
    for (const n of ["employee_id", "hours", "description", "status"]) {
      expect(SENSITIVE.test(n), n).toBe(false);
    }
  });

  it("assigns a sync direction to every table", () => {
    for (const t of Object.values(ALL_TABLES)) {
      expect(SYNC_DIRECTION[getTableConfig(t).name]).toBeDefined();
    }
  });
});
