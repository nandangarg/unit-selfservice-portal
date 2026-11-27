import "server-only";
import { db } from "@/db";
import { auditLog } from "@/db/schema";
import type { Session } from "./types";

/**
 * Builds (does not run) an audit insert so callers can commit it atomically
 * with the write via db.batch([...]). audit_log is append-only: this is the
 * only audit write path and there is deliberately no update/delete.
 * `detail` must be ids/counts/hashes, never free text or sensitive values.
 */
export function auditInsert(
  session: Pick<Session, "employeeId">,
  action: string,
  entity: string,
  entityId: string | null,
  detail?: Record<string, string | number | boolean | null>,
) {
  return db.insert(auditLog).values({
    id: crypto.randomUUID(),
    actorId: session.employeeId,
    action,
    entity,
    entityId,
    detailJson: detail ? JSON.stringify(detail) : null,
  });
}
