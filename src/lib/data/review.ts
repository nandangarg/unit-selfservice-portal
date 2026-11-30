import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { db } from "@/db";
import {
  assignments, CORRECTION_FIELDS, dataCorrections, dataValidations, deliveryScopes, employees, projects,
} from "@/db/schema";
import { auditInsert } from "./audit";
import { correctionStatements } from "./corrections-core";
import { CURRENT_LINES, OUTER_EMPLOYEE_ID, reviewScope } from "./scope";
import { DataError, type Session } from "./types";

export type CorrectionField = (typeof CORRECTION_FIELDS)[number];
type Stmt = Parameters<typeof db.batch>[0][number];
const batch = (s: Stmt[]) => db.batch(s as [Stmt, ...Stmt[]]);

const isApprover = (s: Session) => s.role === "admin" || s.role === "du_head";

/** True for admin/du_head, or anyone who owns at least one delivery scope. */
export async function canReview(session: Session): Promise<boolean> {
  if (isApprover(session)) return true;
  if (!["employee", "lead", "manager"].includes(session.role)) return false;
  const [row] = await db
    .select({ id: deliveryScopes.id })
    .from(deliveryScopes)
    .where(eq(deliveryScopes.employeeId, session.employeeId))
    .limit(1);
  return !!row;
}

async function assertCanReview(session: Session, employeeId: string) {
  const [row] = await db
    .select({ id: employees.employeeId })
    .from(employees)
    .where(and(eq(employees.employeeId, employeeId), reviewScope(session, employees.employeeId)))
    .limit(1);
  if (!row) throw new DataError("That person is not in your review scope.", "forbidden");
}

const lastStatus = sql`(select v.status from data_validations v where v.employee_id = ${OUTER_EMPLOYEE_ID} order by v.validated_at desc, v.rowid desc limit 1)`;

export type QueueRow = {
  employeeId: string;
  name: string;
  email: string;
  designation: string | null;
  account: string | null;
  managerName: string | null;
  streams: string | null;
  lastStatus: "confirmed" | "flagged" | null;
  lastComment: string | null;
  lastAt: string | null;
  pending: number;
};

/** Active people this session may review, with synced values and current review state. */
export async function listReviewQueue(
  session: Session,
  opts: { q?: string; status?: "pending" | "confirmed" | "flagged" | "all"; limit?: number } = {},
): Promise<QueueRow[]> {
  if (!(await canReview(session))) throw new DataError("No review access.", "forbidden");
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 300);
  const q = opts.q?.trim().replace(/[%_\\]/g, "");
  const conds = [eq(employees.status, "active"), reviewScope(session, employees.employeeId)];
  if (q) conds.push(sql`(${employees.canonicalName} LIKE ${`%${q}%`} OR ${employees.email} LIKE ${`%${q}%`})`);
  if (opts.status === "pending") conds.push(sql`${lastStatus} IS NULL`);
  if (opts.status === "confirmed" || opts.status === "flagged") conds.push(sql`${lastStatus} = ${opts.status}`);

  return db
    .select({
      employeeId: employees.employeeId,
      name: employees.canonicalName,
      email: employees.email,
      designation: employees.designation,
      account: employees.account,
      managerName: sql<string | null>`(select m.canonical_name from employees m where m.employee_id =
        (select l.manager_id from (${CURRENT_LINES}) l where l.employee_id = ${OUTER_EMPLOYEE_ID}))`,
      streams: sql<string | null>`(select group_concat(p.name, ', ') from assignments a
        join projects p on p.project_id = a.project_id where a.employee_id = ${OUTER_EMPLOYEE_ID})`,
      lastStatus: sql<"confirmed" | "flagged" | null>`${lastStatus}`,
      lastComment: sql<string | null>`(select v.comment from data_validations v where v.employee_id = ${OUTER_EMPLOYEE_ID} order by v.validated_at desc, v.rowid desc limit 1)`,
      lastAt: sql<string | null>`(select v.validated_at from data_validations v where v.employee_id = ${OUTER_EMPLOYEE_ID} order by v.validated_at desc, v.rowid desc limit 1)`,
      pending: sql<number>`(select count(*) from data_corrections c where c.employee_id = ${OUTER_EMPLOYEE_ID} and c.status = 'pending')`,
    })
    .from(employees)
    .where(and(...conds))
    .orderBy(asc(employees.canonicalName))
    .limit(limit);
}

/** Counts of active people in the session's review scope by latest review state. */
export async function reviewSummary(session: Session) {
  if (!(await canReview(session))) throw new DataError("No review access.", "forbidden");
  const [r] = await db
    .select({
      total: sql<number>`count(*)`,
      confirmed: sql<number>`coalesce(sum(${lastStatus} = 'confirmed'), 0)`,
      flagged: sql<number>`coalesce(sum(${lastStatus} = 'flagged'), 0)`,
      pending: sql<number>`coalesce(sum(${lastStatus} IS NULL), 0)`,
    })
    .from(employees)
    .where(and(eq(employees.status, "active"), reviewScope(session, employees.employeeId)));
  return r;
}

/** Admin/du_head: progress per account. */
export async function validationProgress(session: Session) {
  if (!isApprover(session)) throw new DataError("Admins only.", "forbidden");
  return db
    .select({
      account: sql<string>`coalesce(${employees.account}, '(no account)')`,
      total: sql<number>`count(*)`,
      confirmed: sql<number>`coalesce(sum(${lastStatus} = 'confirmed'), 0)`,
      flagged: sql<number>`coalesce(sum(${lastStatus} = 'flagged'), 0)`,
      pending: sql<number>`coalesce(sum(${lastStatus} IS NULL), 0)`,
    })
    .from(employees)
    .where(eq(employees.status, "active"))
    .groupBy(sql`coalesce(${employees.account}, '(no account)')`)
    .orderBy(asc(sql`coalesce(${employees.account}, '(no account)')`));
}

/** Confirm or flag a person's data. Takes effect immediately (no approval); history is kept. */
export async function validateEmployee(
  session: Session,
  employeeId: string,
  status: "confirmed" | "flagged",
  comment?: string,
): Promise<void> {
  if (status !== "confirmed" && status !== "flagged") throw new DataError("Unknown status.", "invalid");
  await assertCanReview(session, employeeId);
  const note = comment?.trim() || null;
  if (note && note.length > 1000) throw new DataError("Comment is too long (max 1000).", "invalid");
  if (status === "flagged" && !note) throw new DataError("Say what looks wrong when flagging.", "invalid");
  const id = crypto.randomUUID();
  await batch([
    db.insert(dataValidations).values({ id, employeeId, status, comment: note, validatedBy: session.employeeId }),
    auditInsert(session, `validation.${status}`, "data_validations", id, { employeeId }),
  ]);
}

async function resolveProject(raw: string) {
  const v = raw.trim();
  if (!v) throw new DataError("Enter a stream name or id.", "invalid");
  const hits = await db
    .select({ projectId: projects.projectId })
    .from(projects)
    .where(and(eq(projects.status, "active"), sql`(${projects.projectId} = ${v} OR lower(${projects.name}) = ${v.toLowerCase()})`));
  if (hits.length === 0) throw new DataError("No active stream with that name or id.", "invalid");
  if (hits.length > 1) throw new DataError("Several streams have that name; use the stream id.", "invalid");
  return hits[0].projectId;
}

const hrAssigned = async (employeeId: string, projectId: string) =>
  (await db.select({ x: sql<number>`1` }).from(assignments).where(and(eq(assignments.employeeId, employeeId), eq(assignments.projectId, projectId), eq(assignments.source, "hr"))).limit(1)).length > 0;

/**
 * Propose a change to the synced data. Does NOT change anything until an admin/du_head approves.
 * manager: raw = the new manager's work email. assignment_*: raw = stream name or id.
 */
export async function proposeCorrection(
  session: Session,
  employeeId: string,
  field: CorrectionField,
  raw: string,
  comment?: string,
): Promise<void> {
  if (!(CORRECTION_FIELDS as readonly string[]).includes(field)) throw new DataError("Unknown field.", "invalid");
  await assertCanReview(session, employeeId);
  const note = comment?.trim() || null;
  if (note && note.length > 1000) throw new DataError("Comment is too long (max 1000).", "invalid");

  const [emp] = await db.select({ designation: employees.designation, account: employees.account }).from(employees).where(eq(employees.employeeId, employeeId)).limit(1);
  if (!emp) throw new DataError("Employee not found.", "not_found");
  const priorHr = async () =>
    (await db.select({ h: dataCorrections.hrValue }).from(dataCorrections)
      .where(and(eq(dataCorrections.employeeId, employeeId), eq(dataCorrections.field, field), eq(dataCorrections.status, "approved")))
      .orderBy(desc(dataCorrections.decidedAt)).limit(1))[0]?.h;

  let value: string;
  let hrValue: string;
  const text = raw.trim();
  if (field === "manager") {
    const [m] = await db.select({ id: employees.employeeId, status: employees.status }).from(employees).where(sql`lower(${employees.email}) = ${text.toLowerCase()}`).limit(1);
    if (!m) throw new DataError("No employee with that email.", "invalid");
    if (m.status !== "active") throw new DataError("That manager is not active.", "invalid");
    if (m.id === employeeId) throw new DataError("A person cannot be their own manager.", "invalid");
    const [cur] = await db.all<{ manager_id: string | null }>(sql`select manager_id from (${CURRENT_LINES}) where employee_id = ${employeeId}`);
    if (cur?.manager_id === m.id) throw new DataError("That is already the current manager.", "invalid");
    const [hr] = await db.all<{ manager_id: string | null }>(sql`select manager_id from reporting_lines where employee_id = ${employeeId} and source = 'hr' and effective_from <= date('now') order by effective_from desc limit 1`);
    value = m.id;
    hrValue = hr?.manager_id ?? "";
  } else if (field === "designation") {
    if (!text || text.length > 100) throw new DataError("Designation is required (max 100 characters).", "invalid");
    if (text === (emp.designation ?? "")) throw new DataError("No change from the current value.", "invalid");
    value = text;
    hrValue = (await priorHr()) ?? emp.designation ?? "";
  } else if (field === "account") {
    const [a] = await db.selectDistinct({ account: employees.account }).from(employees).where(sql`lower(${employees.account}) = ${text.toLowerCase()}`).limit(1);
    if (!a?.account) throw new DataError("Unknown account (use an existing account name).", "invalid");
    if (a.account === emp.account) throw new DataError("No change from the current value.", "invalid");
    value = a.account;
    hrValue = (await priorHr()) ?? emp.account ?? "";
  } else {
    value = await resolveProject(text);
    const [has] = await db.select({ x: sql<number>`1` }).from(assignments).where(and(eq(assignments.employeeId, employeeId), eq(assignments.projectId, value))).limit(1);
    if (field === "assignment_add" && has) throw new DataError("Already assigned to that stream.", "invalid");
    if (field === "assignment_remove" && !has) throw new DataError("Not assigned to that stream.", "invalid");
    hrValue = (await hrAssigned(employeeId, value)) ? "present" : "absent";
  }

  const [dup] = await db.select({ id: dataCorrections.id }).from(dataCorrections)
    .where(and(eq(dataCorrections.employeeId, employeeId), eq(dataCorrections.field, field), eq(dataCorrections.proposedValue, value), eq(dataCorrections.status, "pending"))).limit(1);
  if (dup) throw new DataError("The same change is already waiting for approval.", "invalid");

  const id = crypto.randomUUID();
  await batch([
    db.insert(dataCorrections).values({ id, employeeId, field, proposedValue: value, hrValue, comment: note, proposedBy: session.employeeId }),
    auditInsert(session, "correction.propose", "data_corrections", id, { employeeId, field }),
  ]);
}

export type CorrectionView = {
  id: string; employeeName: string; field: CorrectionField; proposed: string; hr: string | null;
  status: string; comment: string | null; proposedBy: string; proposedAt: string;
  decidedBy: string | null; decidedAt: string | null; decisionNote: string | null;
};

/** Admin/du_head: all corrections. Everyone else: only the ones they proposed. */
export async function listCorrections(
  session: Session,
  opts: { status?: "pending" | "all"; limit?: number } = {},
): Promise<CorrectionView[]> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 300);
  const subj = alias(employees, "subj");
  const prop = alias(employees, "prop");
  const dec = alias(employees, "dec");
  const show = (col: unknown) => sql<string>`case ${dataCorrections.field}
    when 'manager' then coalesce((select m.canonical_name from employees m where m.employee_id = ${col}), ${col})
    when 'assignment_add' then coalesce((select p.name from projects p where p.project_id = ${col}), ${col})
    when 'assignment_remove' then coalesce((select p.name from projects p where p.project_id = ${col}), ${col})
    else ${col} end`;
  const conds = [];
  if (!isApprover(session)) conds.push(eq(dataCorrections.proposedBy, session.employeeId));
  if (opts.status !== "all") conds.push(eq(dataCorrections.status, "pending"));
  return db
    .select({
      id: dataCorrections.id,
      employeeName: subj.canonicalName,
      field: dataCorrections.field,
      proposed: show(dataCorrections.proposedValue),
      hr: sql<string | null>`${show(dataCorrections.hrValue)}`,
      status: dataCorrections.status,
      comment: dataCorrections.comment,
      proposedBy: prop.canonicalName,
      proposedAt: dataCorrections.proposedAt,
      decidedBy: dec.canonicalName,
      decidedAt: dataCorrections.decidedAt,
      decisionNote: dataCorrections.decisionNote,
    })
    .from(dataCorrections)
    .innerJoin(subj, eq(subj.employeeId, dataCorrections.employeeId))
    .innerJoin(prop, eq(prop.employeeId, dataCorrections.proposedBy))
    .leftJoin(dec, eq(dec.employeeId, dataCorrections.decidedBy))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(dataCorrections.proposedAt))
    .limit(limit);
}

/** Admin/du_head. Approving applies the change at once; the proposer cannot decide their own proposal. */
export async function decideCorrection(
  session: Session,
  id: string,
  decision: "approve" | "reject",
  note?: string,
): Promise<void> {
  if (!isApprover(session)) throw new DataError("Only an admin can decide corrections.", "forbidden");
  if (decision !== "approve" && decision !== "reject") throw new DataError("Unknown decision.", "invalid");
  const [c] = await db.select().from(dataCorrections).where(eq(dataCorrections.id, id)).limit(1);
  if (!c) throw new DataError("Correction not found.", "not_found");
  if (c.status !== "pending") throw new DataError("That correction was already decided.", "invalid");
  if (c.proposedBy === session.employeeId) throw new DataError("You cannot decide your own proposal.", "forbidden");
  const decisionNote = note?.trim() || null;
  if (decisionNote && decisionNote.length > 1000) throw new DataError("Note is too long (max 1000).", "invalid");
  const decidedAt = new Date().toISOString();

  const stmts: Stmt[] = [
    db.update(dataCorrections)
      .set({ status: decision === "approve" ? "approved" : "rejected", decidedBy: session.employeeId, decidedAt, decisionNote })
      .where(and(eq(dataCorrections.id, id), eq(dataCorrections.status, "pending"))),
  ];
  if (decision === "approve") stmts.push(...correctionStatements(db, { ...c, decidedAt }));
  stmts.push(auditInsert(session, `correction.${decision}`, "data_corrections", id, { employeeId: c.employeeId, field: c.field }));
  await batch(stmts);
}
