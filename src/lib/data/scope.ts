import "server-only";
import { sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Session } from "./types";

/**
 * The reporting line in force today for each employee (effective-dated rows,
 * latest effective_from <= today wins).
 */
const CURRENT_LINES = sql`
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
 */
export function employeeScope(session: Session, column: SQLiteColumn): SQL {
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
