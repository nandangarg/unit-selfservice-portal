import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { employeeProfiles, employees } from "@/db/schema";
import { auditInsert } from "./audit";
import { canReview } from "./review";
import { CURRENT_LINES, OUTER_EMPLOYEE_ID, employeeScope } from "./scope";
import { DataError, type Session } from "./types";

type Stmt = Parameters<typeof db.batch>[0][number];

/** Billing type (Fixed / T&M) is visible to delivery managers and above only. */
export const canSeeBilling = (session: Session) => canReview(session);

async function assertCanView(session: Session, employeeId: string) {
  const [row] = await db
    .select({ id: employees.employeeId })
    .from(employees)
    .where(and(eq(employees.employeeId, employeeId), employeeScope(session, employees.employeeId)))
    .limit(1);
  if (!row) throw new DataError("You cannot view that person.", "forbidden");
}

// ---------- Team table ----------

export type TeamFilters = {
  q?: string;
  account?: string;
  stream?: string; // project_id
  manager?: string; // employee_id
  status?: "active" | "inactive" | "all";
  billing?: string;
};

export type TeamRow = {
  employeeId: string;
  name: string;
  email: string;
  designation: string | null;
  account: string | null;
  baseLocation: string | null;
  workLocation: string | null;
  status: string;
  managerName: string | null;
  streams: string | null;
  billingType: string | null; // always null unless the viewer is DM or above
};

const currentManagerId = sql`(select l.manager_id from (${CURRENT_LINES}) l where l.employee_id = ${OUTER_EMPLOYEE_ID})`;

/** People visible to this session (their hierarchy), filtered. */
export async function listTeam(session: Session, f: TeamFilters = {}): Promise<TeamRow[]> {
  const billingOk = await canSeeBilling(session);
  const conds = [employeeScope(session, employees.employeeId)];
  const status = f.status ?? "active";
  if (status !== "all") conds.push(eq(employees.status, status));
  const q = f.q?.trim().replace(/[%_\\]/g, "");
  if (q) conds.push(sql`(${employees.canonicalName} LIKE ${`%${q}%`} OR ${employees.email} LIKE ${`%${q}%`})`);
  if (f.account) conds.push(eq(employees.account, f.account));
  if (f.manager) conds.push(sql`${currentManagerId} = ${f.manager}`);
  if (f.stream) {
    conds.push(sql`exists (select 1 from assignments a where a.employee_id = ${OUTER_EMPLOYEE_ID} and a.project_id = ${f.stream})`);
  }
  if (f.billing && billingOk) conds.push(eq(employees.billingType, f.billing));

  return db
    .select({
      employeeId: employees.employeeId,
      name: employees.canonicalName,
      email: employees.email,
      designation: employees.designation,
      account: employees.account,
      baseLocation: employees.baseLocation,
      workLocation: employees.workLocation,
      status: employees.status,
      managerName: sql<string | null>`(select m.canonical_name from employees m where m.employee_id = ${currentManagerId})`,
      streams: sql<string | null>`(select group_concat(p.name, ', ') from assignments a join projects p on p.project_id = a.project_id where a.employee_id = ${OUTER_EMPLOYEE_ID})`,
      billingType: billingOk ? employees.billingType : sql<string | null>`NULL`,
    })
    .from(employees)
    .where(and(...conds))
    .orderBy(asc(employees.canonicalName))
    .limit(500);
}

/** Filter choices drawn only from people the session can see. */
export async function teamFilterOptions(session: Session) {
  const billingOk = await canSeeBilling(session);
  const scope = employeeScope(session, employees.employeeId);
  const accounts = await db
    .selectDistinct({ v: employees.account })
    .from(employees)
    .where(and(scope, sql`${employees.account} IS NOT NULL AND ${employees.account} <> ''`))
    .orderBy(asc(employees.account));
  const managers = await db.all<{ id: string; name: string }>(sql`
    select distinct m.employee_id as id, m.canonical_name as name
    from employees e join (${CURRENT_LINES}) l on l.employee_id = e.employee_id
    join employees m on m.employee_id = l.manager_id
    where ${employeeScope(session, sql`e.employee_id` as never)}
    order by m.canonical_name`);
  const streams = await db.all<{ id: string; name: string }>(sql`
    select distinct p.project_id as id, p.name as name
    from assignments a join projects p on p.project_id = a.project_id
    where a.employee_id in (select ${employees.employeeId} from ${employees} where ${scope})
    order by p.name`);
  const billing = billingOk
    ? (await db.selectDistinct({ v: employees.billingType }).from(employees)
        .where(and(scope, sql`${employees.billingType} IS NOT NULL`)).orderBy(asc(employees.billingType))).map((b) => b.v as string)
    : [];
  return { accounts: accounts.map((a) => a.v as string), managers, streams, billing };
}

// ---------- Profile ----------

export type Profile = {
  employeeId: string;
  name: string;
  email: string;
  phone: string | null;
  designation: string | null;
  account: string | null;
  baseLocation: string | null;
  workLocation: string | null;
  status: string;
  billingType: string | null;
  streams: { id: string; name: string }[];
  reportingManager: { id: string; name: string } | null;
  deliveryManagers: { id: string; name: string }[];
  isSelf: boolean;
};

/** Profile of one person; only for people in the viewer's hierarchy (or the viewer). */
export async function getProfile(session: Session, employeeId: string): Promise<Profile> {
  await assertCanView(session, employeeId);
  const billingOk = await canSeeBilling(session);
  const [e] = await db
    .select({
      employeeId: employees.employeeId, name: employees.canonicalName, email: employees.email,
      designation: employees.designation, account: employees.account, baseLocation: employees.baseLocation,
      workLocation: employees.workLocation, status: employees.status, billingType: employees.billingType,
      phone: employeeProfiles.phone,
    })
    .from(employees)
    .leftJoin(employeeProfiles, eq(employeeProfiles.employeeId, employees.employeeId))
    .where(eq(employees.employeeId, employeeId))
    .limit(1);
  if (!e) throw new DataError("Person not found.", "not_found");

  const streams = await db.all<{ id: string; name: string }>(sql`
    select p.project_id as id, p.name as name from assignments a join projects p on p.project_id = a.project_id
    where a.employee_id = ${employeeId} order by p.name`);
  const [mgr] = await db.all<{ id: string; name: string }>(sql`
    select m.employee_id as id, m.canonical_name as name from (${CURRENT_LINES}) l
    join employees m on m.employee_id = l.manager_id where l.employee_id = ${employeeId}`);
  // Delivery managers = owners of the person's account or of any of their streams.
  const dms = await db.all<{ id: string; name: string }>(sql`
    select distinct d.employee_id as id, dm.canonical_name as name
    from delivery_scopes d join employees dm on dm.employee_id = d.employee_id
    where (d.scope_type = 'account' and d.scope_id = ${e.account ?? ""})
       or (d.scope_type = 'stream' and d.scope_id in (select project_id from assignments where employee_id = ${employeeId}))
    order by dm.canonical_name`);

  return {
    ...e,
    billingType: billingOk ? e.billingType : null,
    streams,
    reportingManager: mgr ?? null,
    deliveryManagers: dms,
    isSelf: employeeId === session.employeeId,
  };
}

const PHONE = /^\+?[0-9][0-9 ()-]{5,19}$/;

/** A person edits only their own phone. Empty clears it. Audited without the number itself. */
export async function setMyPhone(session: Session, phone: string): Promise<void> {
  const v = phone.trim();
  if (v && !PHONE.test(v)) throw new DataError("Enter a phone number like +91 98765 43210.", "invalid");
  const stmts: Stmt[] = [
    db
      .insert(employeeProfiles)
      .values({ employeeId: session.employeeId, phone: v || null, updatedBy: session.employeeId })
      .onConflictDoUpdate({
        target: employeeProfiles.employeeId,
        set: { phone: v || null, updatedBy: session.employeeId, updatedAt: new Date().toISOString(), syncBatchId: null },
      }),
    auditInsert(session, "profile.phone", "employee_profiles", session.employeeId, { cleared: !v }),
  ];
  await db.batch(stmts as [Stmt, ...Stmt[]]);
}

// ---------- Unity / client timesheet summary (same logic as the GP person view) ----------

const LEAVE_TYPES = ["PLANNED_LEAVE", "CASUAL_LEAVE", "COMP_OFF", "OPTIONAL_HOLIDAY", "LOP", "SPECIAL_LEAVE"];
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export type SummaryRow = {
  month: string;
  unityHrs: number | null; clientHrs: number | null;
  wfoDays: number | null; wfoAvgHrs: number | null;
  leaveDays: number | null; abDays: number | null;
};

function monthRange(start: string, end: string): string[] {
  const out: string[] = [];
  let [y, m] = start.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

export async function getTimesheetSummary(
  session: Session,
  employeeId: string,
  startMonth: string,
  endMonth: string,
): Promise<{ rows: SummaryRow[]; total: SummaryRow }> {
  await assertCanView(session, employeeId);
  if (!MONTH.test(startMonth) || !MONTH.test(endMonth) || startMonth > endMonth) {
    throw new DataError("Pick a valid month range.", "invalid");
  }
  const months = monthRange(startMonth, endMonth);
  if (months.length > 36) throw new DataError("Pick at most 36 months.", "invalid");
  const from = `${startMonth}-01`;
  const to = `${endMonth}-31`;
  const leaveList = sql.join(LEAVE_TYPES.map((t) => sql`${t}`), sql`, `);

  const ts = await db.all<{ month: string; unity: number; client: number; hasUnity: number; hasClient: number; leave: number; ab: number }>(sql`
    select strftime('%Y-%m', work_date) as month,
      sum(case when unity_hours is not null then unity_hours else 0 end) as unity,
      sum(case when client_hours is not null then client_hours else 0 end) as client,
      max(case when unity_hours is not null then 1 else 0 end) as hasUnity,
      max(case when client_hours is not null then 1 else 0 end) as hasClient,
      sum(case when day_type in (${leaveList}) then 1 when day_type = 'HALF_DAY' then 0.5 else 0 end) as leave,
      sum(case when day_type = 'ABSENT' then 1 else 0 end) as ab
    from timesheet_days where employee_id = ${employeeId} and work_date >= ${from} and work_date <= ${to}
    group by month`);
  const att = await db.all<{ month: string; days: number; total: number }>(sql`
    select strftime('%Y-%m', work_date) as month, count(*) as days, sum(wfo_hours) as total
    from attendance_days where employee_id = ${employeeId} and work_date >= ${from} and work_date <= ${to}
    group by month`);
  const tsBy = new Map(ts.map((r) => [r.month, r]));
  const attBy = new Map(att.map((r) => [r.month, r]));

  const rows: SummaryRow[] = months.map((month) => {
    const t = tsBy.get(month);
    const a = attBy.get(month);
    return {
      month,
      unityHrs: t?.hasUnity ? t.unity : null,
      clientHrs: t?.hasClient ? t.client : null,
      leaveDays: t?.hasUnity ? t.leave : null,
      abDays: t?.hasUnity ? Math.trunc(t.ab) : null,
      wfoDays: a ? a.days : null,
      wfoAvgHrs: a && a.days ? Math.round((a.total / a.days) * 100) / 100 : null,
    };
  });
  const sum = (pick: (r: SummaryRow) => number | null) => {
    const v = rows.map(pick).filter((x): x is number => x !== null);
    return v.length ? v.reduce((p, c) => p + c, 0) : null;
  };
  const wfoDays = sum((r) => r.wfoDays);
  const wfoTotal = rows.reduce((p, r) => p + (r.wfoAvgHrs ?? 0) * (r.wfoDays ?? 0), 0);
  const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
  return {
    rows,
    total: {
      month: "Total",
      unityHrs: round1(sum((r) => r.unityHrs)),
      clientHrs: round1(sum((r) => r.clientHrs)),
      leaveDays: sum((r) => r.leaveDays),
      abDays: sum((r) => r.abDays),
      wfoDays,
      wfoAvgHrs: wfoDays ? Math.round((wfoTotal / wfoDays) * 100) / 100 : null,
    },
  };
}
