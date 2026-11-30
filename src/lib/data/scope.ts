import "server-only";
import { sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Session } from "./types";

/**
 * The reporting line in force today for each employee (effective-dated rows,
 * latest effective_from <= today wins).
 */
/**
 * Explicit outer-row reference for correlated subqueries. Do NOT write `${employees.employeeId}` inside a raw
 * SQL select-list subquery: in a single-table select Drizzle drops the table prefix there, so the inner
 * `x.employee_id = employee_id` compares a column to itself and matches every row.
 */
export const OUTER_EMPLOYEE_ID = sql.raw('"employees"."employee_id"');

export const CURRENT_LINES = sql`
  SELECT rl.employee_id, rl.manager_id, rl.lead_id
  FROM reporting_lines rl
  WHERE rl.effective_from = (
    SELECT max(x.effective_from) FROM reporting_lines x
    WHERE x.employee_id = rl.employee_id AND x.effective_from <= date('now')
  )`;

/**
 * SQL predicate restricting `column` (an employee_id column) to the employees
 * this session may see. Deny by default: unknown roles match nothing.
 *
 *   employee  self
 *   lead      self + current direct reports (lead_id)
 *   manager   lead scope + everyone below them via manager_id, transitively
 *   du_head   everyone
 *   admin     everyone (owner decision 2026-11-28; was "no data browsing")
 *
 * Delivery managers (owners of delivery_scopes rows) additionally see everyone in their accounts and
 * streams (owner decision 2026-11-30: "DM can see all data as per hierarchy").
 */
export function employeeScope(session: Session, column: SQLiteColumn): SQL {
  const base = baseEmployeeScope(session, column);
  if (session.role === "employee" || session.role === "lead" || session.role === "manager") {
    return sql`(${base} OR ${dmScope(session.employeeId, column)})`;
  }
  return base;
}

function baseEmployeeScope(session: Session, column: SQLiteColumn): SQL {
  const me = session.employeeId;
  switch (session.role) {
    case "employee":
      return sql`${column} = ${me}`;
    case "lead":
      return sql`(${column} = ${me} OR ${column} IN (
        SELECT employee_id FROM (${CURRENT_LINES}) WHERE lead_id = ${me}))`;
    case "manager":
      return sql`(${column} = ${me}
        OR ${column} IN (
          SELECT employee_id FROM (${CURRENT_LINES}) WHERE lead_id = ${me})
        OR ${column} IN (
          WITH RECURSIVE cur(employee_id, manager_id) AS (
            SELECT employee_id, manager_id FROM (${CURRENT_LINES})
          ),
          sub(id) AS (
            SELECT employee_id FROM cur WHERE manager_id = ${me}
            UNION
            SELECT cur.employee_id FROM cur JOIN sub ON cur.manager_id = sub.id
          )
          SELECT id FROM sub))`;
    case "du_head":
    case "admin":
      return sql`1 = 1`;
    default:
      return sql`0 = 1`;
  }
}

/** Employees in an account or stream owned by `me` via delivery_scopes (admin-managed). */
export function dmScope(me: string, column: SQLiteColumn): SQL {
  return sql`(${column} IN (
      SELECT e.employee_id FROM employees e
      JOIN delivery_scopes d ON d.scope_type = 'account' AND d.scope_id = e.account
      WHERE d.employee_id = ${me})
    OR ${column} IN (
      SELECT a.employee_id FROM assignments a
      JOIN delivery_scopes d ON d.scope_type = 'stream' AND d.scope_id = a.project_id
      WHERE d.employee_id = ${me}))`;
}

/**
 * Who this session may REVIEW (validate/propose corrections for).
 *   admin, du_head  everyone
 *   anyone else     employees in an account or stream they own via delivery_scopes (admin-managed)
 */
export function reviewScope(session: Session, column: SQLiteColumn): SQL {
  switch (session.role) {
    case "admin":
    case "du_head":
      return sql`1 = 1`;
    case "employee":
    case "lead":
    case "manager":
      return dmScope(session.employeeId, column);
    default:
      return sql`0 = 1`;
  }
}
