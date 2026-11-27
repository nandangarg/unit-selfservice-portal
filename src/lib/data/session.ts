import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { employees, ROLES, userRoles } from "@/db/schema";
import type { Session } from "./types";

/**
 * Maps a *verified* email to a portal session. The caller (src/lib/auth) is
 * responsible for verification. Returns null (no access) when the email is
 * unknown, the employee is inactive, or no role has been granted.
 */
export async function resolveSessionByEmail(
  email: string,
): Promise<Session | null> {
  const [row] = await db
    .select({
      employeeId: employees.employeeId,
      name: employees.canonicalName,
      status: employees.status,
      role: userRoles.role,
    })
    .from(employees)
    .innerJoin(userRoles, eq(userRoles.employeeId, employees.employeeId))
    .where(sql`lower(${employees.email}) = ${email.trim().toLowerCase()}`)
    .limit(1);

  if (!row || row.status !== "active") return null;
  if (!(ROLES as readonly string[]).includes(row.role)) return null;
  return { employeeId: row.employeeId, name: row.name, role: row.role };
}
