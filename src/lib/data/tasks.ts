import "server-only";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { assignments, employees, projects, taskEntries } from "@/db/schema";
import { employeeScope } from "./scope";
import { DataError, type Session } from "./types";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAILY_WARN_HOURS = 12;

/** Roles that log their own time. */
const CAN_LOG: ReadonlySet<Session["role"]> = new Set([
  "employee",
  "lead",
  "manager",
  "du_head",
  "admin",
]);

export type TaskRow = {
  id: string;
  workDate: string;
  hours: number;
  description: string;
  status: string;
  employeeId: string;
  employeeName: string;
  projectName: string;
};

/** Task entries visible to this session (own, team or subtree by role). */
export async function listTaskEntries(
  session: Session,
  opts: { from?: string; to?: string; limit?: number; employeeId?: string } = {},
): Promise<TaskRow[]> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const conds = [employeeScope(session, taskEntries.employeeId)];
  if (opts.employeeId) conds.push(eq(taskEntries.employeeId, opts.employeeId));
  if (opts.from) conds.push(gte(taskEntries.workDate, opts.from));
  if (opts.to) conds.push(lte(taskEntries.workDate, opts.to));

  return db
    .select({
      id: taskEntries.id,
      workDate: taskEntries.workDate,
      hours: taskEntries.hours,
      description: taskEntries.description,
      status: taskEntries.status,
      employeeId: taskEntries.employeeId,
      employeeName: employees.canonicalName,
      projectName: projects.name,
    })
    .from(taskEntries)
    .innerJoin(employees, eq(employees.employeeId, taskEntries.employeeId))
    .innerJoin(projects, eq(projects.projectId, taskEntries.projectId))
    .where(and(...conds))
    .orderBy(desc(taskEntries.workDate), desc(taskEntries.createdAt))
    .limit(limit);
}

/** Projects the session's own employee is assigned to (for the entry form). */
export async function listMyProjects(session: Session) {
  if (!CAN_LOG.has(session.role)) return [];
  return db
    .selectDistinct({ projectId: projects.projectId, name: projects.name })
    .from(assignments)
    .innerJoin(projects, eq(projects.projectId, assignments.projectId))
    .where(
      and(
        eq(assignments.employeeId, session.employeeId),
        eq(projects.status, "active"),
      ),
    )
    .orderBy(projects.name);
}

export type CreateTaskInput = {
  projectId: string;
  workDate: string;
  hours: number;
  description: string;
};

/**
 * Logs time for the session's own employee only; the employee id is never
 * taken from input. The project must be one they are assigned to on that date.
 * Write and audit row commit atomically. Returns a warning when the day's
 * total exceeds 12h (allowed, but flagged).
 */
export async function createTaskEntry(
  session: Session,
  input: CreateTaskInput,
): Promise<{ id: string; warning?: string }> {
  if (!CAN_LOG.has(session.role)) {
    throw new DataError("Your role cannot log time.", "forbidden");
  }
  const description = input.description.trim();
  if (!DATE.test(input.workDate) || Number.isNaN(Date.parse(input.workDate))) {
    throw new DataError("Work date must be YYYY-MM-DD.", "invalid");
  }
  if (!Number.isFinite(input.hours) || input.hours <= 0 || input.hours > 24) {
    throw new DataError("Hours must be greater than 0 and at most 24.", "invalid");
  }
  if (description.length === 0 || description.length > 2000) {
    throw new DataError("Description is required (max 2000 characters).", "invalid");
  }

  const [assigned] = await db
    .select({ projectId: assignments.projectId })
    .from(assignments)
    .innerJoin(projects, eq(projects.projectId, assignments.projectId))
    .where(
      and(
        eq(assignments.employeeId, session.employeeId),
        eq(assignments.projectId, input.projectId),
        eq(projects.status, "active"),
        sql`(${assignments.startDate} IS NULL OR ${assignments.startDate} <= ${input.workDate})`,
        sql`(${assignments.endDate} IS NULL OR ${assignments.endDate} >= ${input.workDate})`,
      ),
    )
    .limit(1);
  if (!assigned) {
    throw new DataError("You are not assigned to that project on that date.", "forbidden");
  }

  const same = and(
    eq(taskEntries.employeeId, session.employeeId),
    eq(taskEntries.projectId, input.projectId),
    eq(taskEntries.workDate, input.workDate),
    eq(taskEntries.description, description),
    eq(taskEntries.hours, input.hours),
  );
  const duplicate = () =>
    new DataError("You already logged this exact entry (same project, date, hours and description).", "invalid");
  const [dup] = await db.select({ id: taskEntries.id }).from(taskEntries).where(same).limit(1);
  if (dup) throw duplicate();

  const [{ total }] = await db
    .select({ total: sql<number>`coalesce(sum(${taskEntries.hours}), 0)` })
    .from(taskEntries)
    .where(
      and(
        eq(taskEntries.employeeId, session.employeeId),
        eq(taskEntries.workDate, input.workDate),
      ),
    );

  // Conditional insert (and audit) so two identical concurrent requests cannot both succeed.
  const id = crypto.randomUUID();
  await db.batch([
    db.run(sql`INSERT INTO task_entries (id, employee_id, project_id, work_date, description, hours, source, status)
      SELECT ${id}, ${session.employeeId}, ${input.projectId}, ${input.workDate}, ${description}, ${input.hours}, 'manual', 'submitted'
      WHERE NOT EXISTS (SELECT 1 FROM task_entries WHERE employee_id = ${session.employeeId} AND project_id = ${input.projectId}
        AND work_date = ${input.workDate} AND description = ${description} AND hours = ${input.hours})`),
    db.run(sql`INSERT INTO audit_log (id, actor_id, action, entity, entity_id, detail_json)
      SELECT ${crypto.randomUUID()}, ${session.employeeId}, 'task.create', 'task_entries', ${id},
        ${JSON.stringify({ projectId: input.projectId, workDate: input.workDate, hours: input.hours })}
      WHERE EXISTS (SELECT 1 FROM task_entries WHERE id = ${id})`),
  ]);
  const [saved] = await db.select({ id: taskEntries.id }).from(taskEntries).where(eq(taskEntries.id, id)).limit(1);
  if (!saved) throw duplicate();

  const dayTotal = total + input.hours;
  return dayTotal > DAILY_WARN_HOURS
    ? { id, warning: `Total for ${input.workDate} is now ${dayTotal}h.` }
    : { id };
}
