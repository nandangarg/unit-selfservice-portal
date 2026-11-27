import "server-only";
import { and, asc, eq, like, or } from "drizzle-orm";
import { db } from "@/db";
import { employees, ROLES, userRoles } from "@/db/schema";
import { auditInsert } from "./audit";
import { DataError, type Role, type Session } from "./types";

function requireAdmin(session: Session) {
  if (session.role !== "admin") throw new DataError("Admins only.", "forbidden");
}

export type EmployeeRoleRow = {
  employeeId: string;
  name: string;
  email: string;
  designation: string | null;
  status: string;
  role: Role | null;
};

/** Admin-only: employees with their current portal role (null = no access). */
export async function listEmployeeRoles(
  session: Session,
  opts: { q?: string; limit?: number } = {},
): Promise<EmployeeRoleRow[]> {
  requireAdmin(session);
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
  const q = opts.q?.trim().replace(/[%_\\]/g, "");
  const match = q
    ? or(like(employees.canonicalName, `%${q}%`), like(employees.email, `%${q}%`))
    : undefined;
  return db
    .select({
      employeeId: employees.employeeId,
      name: employees.canonicalName,
      email: employees.email,
      designation: employees.designation,
      status: employees.status,
      role: userRoles.role,
    })
    .from(employees)
    .leftJoin(userRoles, eq(userRoles.employeeId, employees.employeeId))
    .where(match)
    .orderBy(asc(employees.canonicalName))
    .limit(limit);
}

/**
 * Admin-only. role=null revokes. Admins cannot change their own role (prevents lockout).
 * Only active employees can be granted a role. Write + audit row commit atomically.
 */
export async function setUserRole(
  session: Session,
  employeeId: string,
  role: Role | null,
): Promise<void> {
  requireAdmin(session);
  if (role !== null && !(ROLES as readonly string[]).includes(role)) {
    throw new DataError("Unknown role.", "invalid");
  }
  if (employeeId === session.employeeId) {
    throw new DataError("You cannot change your own role.", "forbidden");
  }
  const [target] = await db
    .select({ status: employees.status, current: userRoles.role })
    .from(employees)
    .leftJoin(userRoles, eq(userRoles.employeeId, employees.employeeId))
    .where(eq(employees.employeeId, employeeId))
    .limit(1);
  if (!target) throw new DataError("Employee not found.", "not_found");
  if (role !== null && target.status !== "active") {
    throw new DataError("Only active employees can be granted a role.", "invalid");
  }
  if ((target.current ?? null) === role) return; // no-op, nothing to audit

  const detail = { role, previous: target.current ?? null };
  if (role === null) {
    await db.batch([
      db.delete(userRoles).where(and(eq(userRoles.employeeId, employeeId))),
      auditInsert(session, "role.revoke", "user_roles", employeeId, detail),
    ]);
  } else {
    await db.batch([
      db
        .insert(userRoles)
        .values({ employeeId, role, grantedBy: session.employeeId })
        .onConflictDoUpdate({
          target: userRoles.employeeId,
          set: { role, grantedBy: session.employeeId },
        }),
      auditInsert(session, "role.grant", "user_roles", employeeId, detail),
    ]);
  }
}
