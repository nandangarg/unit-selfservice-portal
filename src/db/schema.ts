import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/**
 * SECURITY: this schema must never contain compensation data
 * (CTC, salary, rates, GM, cost, FX). scripts/gen-contract.ts and
 * tests/schema-safety.test.ts enforce this.
 *
 * Sync direction (see SYNC_DIRECTION below):
 *   reference   local -> portal, overwritten each sync
 *   submission  portal -> local, append-only, staged
 *   portal_only never leaves the portal
 */

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;

// ---------- Reference data (local -> portal) ----------

export const employees = sqliteTable(
  "employees",
  {
    employeeId: text("employee_id").primaryKey(),
    canonicalName: text("canonical_name").notNull(),
    email: text("email").notNull(),
    designation: text("designation"),
    du: text("du"),
    account: text("account"),
    status: text("status").notNull().default("active"), // active | inactive
  },
  (t) => [uniqueIndex("employees_email_uq").on(t.email)],
);

export const reportingLines = sqliteTable(
  "reporting_lines",
  {
    employeeId: text("employee_id")
      .notNull()
      .references(() => employees.employeeId),
    managerId: text("manager_id").references(() => employees.employeeId),
    leadId: text("lead_id").references(() => employees.employeeId),
    effectiveFrom: text("effective_from").notNull(), // YYYY-MM-DD
  },
  (t) => [
    uniqueIndex("reporting_lines_emp_from_uq").on(t.employeeId, t.effectiveFrom),
    index("reporting_lines_manager_idx").on(t.managerId),
    index("reporting_lines_lead_idx").on(t.leadId),
  ],
);

export const projects = sqliteTable("projects", {
  projectId: text("project_id").primaryKey(),
  name: text("name").notNull(),
  account: text("account"),
  status: text("status").notNull().default("active"),
});

export const assignments = sqliteTable(
  "assignments",
  {
    employeeId: text("employee_id")
      .notNull()
      .references(() => employees.employeeId),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.projectId),
    role: text("role"),
    startDate: text("start_date"),
    endDate: text("end_date"),
  },
  (t) => [
    uniqueIndex("assignments_emp_proj_start_uq").on(
      t.employeeId,
      t.projectId,
      t.startDate,
    ),
  ],
);

// ---------- Portal-owned ----------

export const ROLES = ["employee", "lead", "manager", "du_head", "admin"] as const;
export type UserRole = (typeof ROLES)[number];

export const userRoles = sqliteTable("user_roles", {
  employeeId: text("employee_id")
    .primaryKey()
    .references(() => employees.employeeId),
  role: text("role", { enum: ROLES }).notNull(),
  grantedBy: text("granted_by").notNull(),
  grantedAt: text("granted_at").notNull().default(now),
});

export const syncBatches = sqliteTable("sync_batches", {
  batchId: text("batch_id").primaryKey(),
  direction: text("direction", { enum: ["pull"] }).notNull(),
  startedAt: text("started_at").notNull().default(now),
  completedAt: text("completed_at"),
  rowCount: integer("row_count"),
});

// ---------- Submissions (portal -> local) ----------

export const SUBMISSION_STATUS = [
  "draft",
  "submitted",
  "approved",
  "rejected",
  "synced",
] as const;

export const taskEntries = sqliteTable(
  "task_entries",
  {
    id: text("id").primaryKey(),
    employeeId: text("employee_id")
      .notNull()
      .references(() => employees.employeeId),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.projectId),
    workDate: text("work_date").notNull(), // YYYY-MM-DD
    description: text("description").notNull(),
    hours: real("hours").notNull(),
    source: text("source", { enum: ["manual", "jira", "ado"] })
      .notNull()
      .default("manual"),
    externalRef: text("external_ref"),
    status: text("status", { enum: SUBMISSION_STATUS })
      .notNull()
      .default("submitted"),
    syncBatchId: text("sync_batch_id").references(() => syncBatches.batchId),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [
    check("task_hours_range", sql`${t.hours} > 0 AND ${t.hours} <= 24`),
    // Re-importing the same Jira/ADO export must not duplicate rows.
    uniqueIndex("task_entries_source_ref_uq").on(t.source, t.externalRef),
    index("task_entries_emp_date_idx").on(t.employeeId, t.workDate),
    index("task_entries_status_idx").on(t.status),
  ],
);

export const learningEntries = sqliteTable(
  "learning_entries",
  {
    id: text("id").primaryKey(),
    employeeId: text("employee_id")
      .notNull()
      .references(() => employees.employeeId),
    title: text("title").notNull(),
    provider: text("provider"),
    completedOn: text("completed_on"),
    hours: real("hours"),
    notes: text("notes"),
    status: text("status", { enum: SUBMISSION_STATUS })
      .notNull()
      .default("submitted"),
    syncBatchId: text("sync_batch_id").references(() => syncBatches.batchId),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [index("learning_emp_idx").on(t.employeeId)],
);

export const aiAchievements = sqliteTable(
  "ai_achievements",
  {
    id: text("id").primaryKey(),
    employeeId: text("employee_id")
      .notNull()
      .references(() => employees.employeeId),
    title: text("title").notNull(),
    description: text("description"),
    impact: text("impact"),
    achievedOn: text("achieved_on"),
    status: text("status", { enum: SUBMISSION_STATUS })
      .notNull()
      .default("submitted"),
    syncBatchId: text("sync_batch_id").references(() => syncBatches.batchId),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [index("ai_emp_idx").on(t.employeeId)],
);

export const formDefinitions = sqliteTable("form_definitions", {
  formId: text("form_id").primaryKey(),
  title: text("title").notNull(),
  kind: text("kind").notNull(), // participation | nomination | custom
  fieldsJson: text("fields_json").notNull(), // field spec array
  requiresApproval: integer("requires_approval", { mode: "boolean" })
    .notNull()
    .default(false),
  isOpen: integer("is_open", { mode: "boolean" }).notNull().default(true),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull().default(now),
});

export const formSubmissions = sqliteTable(
  "form_submissions",
  {
    id: text("id").primaryKey(),
    formId: text("form_id")
      .notNull()
      .references(() => formDefinitions.formId),
    employeeId: text("employee_id")
      .notNull()
      .references(() => employees.employeeId),
    payloadJson: text("payload_json").notNull(),
    status: text("status", { enum: SUBMISSION_STATUS })
      .notNull()
      .default("submitted"),
    approverId: text("approver_id").references(() => employees.employeeId),
    decidedAt: text("decided_at"),
    syncBatchId: text("sync_batch_id").references(() => syncBatches.batchId),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [
    index("form_sub_form_idx").on(t.formId),
    index("form_sub_emp_idx").on(t.employeeId),
    index("form_sub_status_idx").on(t.status),
  ],
);

// Append-only: the app's DB token should have INSERT/SELECT only on this table.
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    action: text("action").notNull(), // e.g. task.create, form.approve, role.grant
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    detailJson: text("detail_json"), // diff/hashes, never raw sensitive data
    ip: text("ip"),
    at: text("at").notNull().default(now),
  },
  (t) => [index("audit_actor_idx").on(t.actorId), index("audit_at_idx").on(t.at)],
);

export type SyncDirection = "reference" | "submission" | "portal_only";

/** Every table MUST be listed here; gen-contract.ts fails otherwise. */
export const SYNC_DIRECTION: Record<string, SyncDirection> = {
  employees: "reference",
  reporting_lines: "reference",
  projects: "reference",
  assignments: "reference",
  user_roles: "portal_only",
  sync_batches: "portal_only",
  task_entries: "submission",
  learning_entries: "submission",
  ai_achievements: "submission",
  form_definitions: "submission",
  form_submissions: "submission",
  audit_log: "submission",
};

export const ALL_TABLES = {
  employees,
  reportingLines,
  projects,
  assignments,
  userRoles,
  syncBatches,
  taskEntries,
  learningEntries,
  aiAchievements,
  formDefinitions,
  formSubmissions,
  auditLog,
};
