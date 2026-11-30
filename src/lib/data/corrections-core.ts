/**
 * Applies approved corrections on top of HR-synced data. Shared by the app (on approval) and
 * scripts/sync-reference.ts (after every sync), so it takes `db` as a parameter and must not
 * import "server-only" or "@/db". All statements are idempotent.
 */
import { and, eq, sql } from "drizzle-orm";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "../../db/schema";

const { assignments, auditLog, dataCorrections, employees, reportingLines } = schema;

export type CoreDb = LibSQLDatabase<typeof schema>;
export type CorrectionRow = typeof dataCorrections.$inferSelect;
export type BatchStmt = Parameters<CoreDb["batch"]>[0][number];

type Applicable = Pick<CorrectionRow, "employeeId" | "field" | "proposedValue" | "decidedAt">;

/** Statements that make the correction effective in the main tables. */
export function correctionStatements(db: CoreDb, c: Applicable): BatchStmt[] {
  const v = c.proposedValue;
  switch (c.field) {
    case "manager":
      return [
        db
          .insert(reportingLines)
          .values({
            employeeId: c.employeeId,
            managerId: v,
            leadId: null,
            // Wins over the HR row (effective 1970-01-01); the latest decision date wins among corrections.
            effectiveFrom: (c.decidedAt ?? new Date().toISOString()).slice(0, 10),
            source: "portal",
          })
          .onConflictDoUpdate({
            target: [reportingLines.employeeId, reportingLines.effectiveFrom],
            set: { managerId: v, source: "portal" },
          }),
      ];
    case "designation":
      return [db.update(employees).set({ designation: v }).where(eq(employees.employeeId, c.employeeId))];
    case "account":
      return [db.update(employees).set({ account: v }).where(eq(employees.employeeId, c.employeeId))];
    case "assignment_add":
      return [
        db.run(sql`INSERT INTO assignments (employee_id, project_id, role, start_date, end_date, source)
          SELECT ${c.employeeId}, ${v}, NULL, NULL, NULL, 'portal'
          WHERE NOT EXISTS (SELECT 1 FROM assignments WHERE employee_id = ${c.employeeId} AND project_id = ${v})`),
      ];
    case "assignment_remove":
      return [db.delete(assignments).where(and(eq(assignments.employeeId, c.employeeId), eq(assignments.projectId, v)))];
  }
}

/** Statements that undo the portal-side row of a correction once HR matches it again. */
function releaseStatements(db: CoreDb, c: Applicable): BatchStmt[] {
  if (c.field === "manager") {
    return [
      db.delete(reportingLines).where(
        and(
          eq(reportingLines.employeeId, c.employeeId),
          eq(reportingLines.source, "portal"),
          eq(reportingLines.effectiveFrom, (c.decidedAt ?? "").slice(0, 10)),
        ),
      ),
    ];
  }
  if (c.field === "assignment_add") {
    return [
      db.delete(assignments).where(
        and(eq(assignments.employeeId, c.employeeId), eq(assignments.projectId, c.proposedValue), eq(assignments.source, "portal")),
      ),
    ];
  }
  return [];
}

/** HR-side facts after a sync, used to detect mismatches (values are ids/flags, not free text). */
export type HrView = {
  employees: { employeeId: string; designation?: string | null; account?: string | null }[];
  reportingLines: { employeeId: string; managerId?: string | null }[];
  assignments: { employeeId: string; projectId: string }[];
};

const hrValueFor = (hr: HrView, c: Pick<CorrectionRow, "employeeId" | "field" | "proposedValue">): string | null | undefined => {
  const e = hr.employees.find((x) => x.employeeId === c.employeeId);
  if (!e) return undefined; // employee no longer in HR data: leave the correction alone
  switch (c.field) {
    case "manager":
      return hr.reportingLines.find((l) => l.employeeId === c.employeeId)?.managerId ?? "";
    case "designation":
      return e.designation ?? "";
    case "account":
      return e.account ?? "";
    case "assignment_add":
    case "assignment_remove":
      return hr.assignments.some((a) => a.employeeId === c.employeeId && a.projectId === c.proposedValue)
        ? "present"
        : "absent";
  }
};

const audit = (db: CoreDb, action: string, c: CorrectionRow, detail: Record<string, string>) =>
  db.insert(auditLog).values({
    id: crypto.randomUUID(),
    actorId: "sync",
    action,
    entity: "data_corrections",
    entityId: c.id,
    detailJson: JSON.stringify({ field: c.field, ...detail }),
  });

/**
 * Called inside the sync batch with the freshly synced HR data. For every approved correction:
 *  - HR now equals the proposal  -> mark 'resolved', release the portal row, audit (HR governs again)
 *  - HR changed since proposal   -> keep the correction effective, record the new HR value, audit a mismatch
 *  - otherwise                   -> re-apply it (the sync just replaced the HR rows)
 */
export function reapplyApproved(db: CoreDb, approved: CorrectionRow[], hr: HrView) {
  const stmts: BatchStmt[] = [];
  const stats = { reapplied: 0, resolved: 0, mismatched: 0 };
  const ordered = [...approved].sort((a, b) => (a.decidedAt ?? "").localeCompare(b.decidedAt ?? ""));
  for (const c of ordered) {
    const hrNow = hrValueFor(hr, c);
    const matches =
      c.field === "assignment_remove" ? hrNow === "absent" : hrNow !== undefined && hrNow === (c.field === "assignment_add" ? "present" : c.proposedValue);
    if (hrNow !== undefined && matches) {
      stmts.push(
        ...releaseStatements(db, c),
        db.update(dataCorrections).set({ status: "resolved", hrValue: hrNow }).where(eq(dataCorrections.id, c.id)),
        audit(db, "correction.resolved", c, { reason: "HR now matches" }),
      );
      stats.resolved++;
      continue;
    }
    stmts.push(...correctionStatements(db, c));
    stats.reapplied++;
    if (hrNow !== undefined && (c.hrValue ?? "") !== hrNow && c.field !== "assignment_add" && c.field !== "assignment_remove") {
      stmts.push(
        db.update(dataCorrections).set({ hrValue: hrNow }).where(eq(dataCorrections.id, c.id)),
        audit(db, "correction.hr_mismatch", c, { note: "HR value changed since proposal; correction still applies" }),
      );
      stats.mismatched++;
    }
  }
  return { stmts, stats };
}
