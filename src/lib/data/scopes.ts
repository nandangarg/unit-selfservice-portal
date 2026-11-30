import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { deliveryScopes, employees, projects, userRoles } from "@/db/schema";
import { auditInsert } from "./audit";
import { DataError, type Session } from "./types";

function requireAdmin(session: Session) {
  if (session.role !== "admin") throw new DataError("Admins only.", "forbidden");
}

export type ScopeRow = {
  id: string;
  dmName: string;
  dmEmail: string;
  scopeType: "account" | "stream";
  scopeId: string;
  scopeLabel: string;
};

/** Admin-only: every delivery scope with a readable label. */
export async function listDeliveryScopes(session: Session): Promise<ScopeRow[]> {
  requireAdmin(session);
  return db
    .select({
      id: deliveryScopes.id,
      dmName: employees.canonicalName,
      dmEmail: employees.email,
      scopeType: deliveryScopes.scopeType,
      scopeId: deliveryScopes.scopeId,
      scopeLabel: sql<string>`case ${deliveryScopes.scopeType}
        when 'stream' then coalesce((select p.name || ' (' || coalesce(p.account, '-') || ')' from projects p where p.project_id = ${deliveryScopes.scopeId}), ${deliveryScopes.scopeId})
        else ${deliveryScopes.scopeId} end`,
    })
    .from(deliveryScopes)
    .innerJoin(employees, eq(employees.employeeId, deliveryScopes.employeeId))
    .orderBy(asc(employees.canonicalName), asc(deliveryScopes.scopeType));
}

/** Admin-only: choices for the "add scope" form. */
export async function listScopeOptions(session: Session) {
  requireAdmin(session);
  const accounts = await db
    .selectDistinct({ account: employees.account })
    .from(employees)
    .where(sql`${employees.account} IS NOT NULL AND ${employees.account} <> ''`)
    .orderBy(asc(employees.account));
  const streams = await db
    .select({ projectId: projects.projectId, name: projects.name, account: projects.account })
    .from(projects)
    .where(eq(projects.status, "active"))
    .orderBy(asc(projects.account), asc(projects.name));
  return { accounts: accounts.map((a) => a.account as string), streams };
}

/**
 * Admin-only. choice is "account:<name>" or "stream:<project_id>". The DM is found by email and must be an
 * active employee. If they have no portal role yet they are granted `manager` so they can sign in.
 */
export async function addDeliveryScope(session: Session, dmEmail: string, choice: string): Promise<void> {
  requireAdmin(session);
  const [type, ...rest] = choice.split(":");
  const scopeId = rest.join(":");
  if ((type !== "account" && type !== "stream") || !scopeId) throw new DataError("Pick an account or stream.", "invalid");

  const [dm] = await db
    .select({ id: employees.employeeId, status: employees.status, role: userRoles.role })
    .from(employees)
    .leftJoin(userRoles, eq(userRoles.employeeId, employees.employeeId))
    .where(sql`lower(${employees.email}) = ${dmEmail.trim().toLowerCase()}`)
    .limit(1);
  if (!dm) throw new DataError("No employee with that email.", "not_found");
  if (dm.status !== "active") throw new DataError("That employee is not active.", "invalid");

  if (type === "account") {
    const [ok] = await db.select({ a: employees.account }).from(employees).where(eq(employees.account, scopeId)).limit(1);
    if (!ok) throw new DataError("Unknown account.", "invalid");
  } else {
    const [ok] = await db.select({ p: projects.projectId }).from(projects).where(eq(projects.projectId, scopeId)).limit(1);
    if (!ok) throw new DataError("Unknown stream.", "invalid");
  }

  const id = crypto.randomUUID();
  type Stmt = Parameters<typeof db.batch>[0][number];
  const stmts: Stmt[] = [
    db.insert(deliveryScopes).values({ id, employeeId: dm.id, scopeType: type, scopeId, createdBy: session.employeeId }).onConflictDoNothing(),
    auditInsert(session, "scope.add", "delivery_scopes", id, { dm: dm.id, type, scopeId }),
  ];
  if (!dm.role) {
    stmts.push(
      db.insert(userRoles).values({ employeeId: dm.id, role: "manager", grantedBy: session.employeeId }),
      auditInsert(session, "role.grant", "user_roles", dm.id, { role: "manager", previous: null, via: "scope.add" }),
    );
  }
  await db.batch(stmts as [Stmt, ...Stmt[]]);
}

export async function removeDeliveryScope(session: Session, id: string): Promise<void> {
  requireAdmin(session);
  const [row] = await db.select().from(deliveryScopes).where(eq(deliveryScopes.id, id)).limit(1);
  if (!row) throw new DataError("Scope not found.", "not_found");
  await db.batch([
    db.delete(deliveryScopes).where(and(eq(deliveryScopes.id, id))),
    auditInsert(session, "scope.remove", "delivery_scopes", id, { dm: row.employeeId, type: row.scopeType, scopeId: row.scopeId }),
  ]);
}
