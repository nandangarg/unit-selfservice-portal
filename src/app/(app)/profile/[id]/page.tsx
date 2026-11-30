import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { getProfile, getTimesheetSummary, type SummaryRow } from "@/lib/data/people";
import { listTaskEntries } from "@/lib/data/tasks";
import { DataError } from "@/lib/data/types";
import { savePhone } from "./actions";

export default function ProfilePage({ params, searchParams }: PageProps<"/profile/[id]">) {
  return (
    <main className="mx-auto w-full max-w-5xl p-6">
      <Suspense fallback={<p className="text-zinc-500">Loading…</p>}>
        <Profile params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const field = "rounded-md border border-zinc-300 bg-white p-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const card = "rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900";
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

/** Same month list as the GP person view: Jan 2025 up to the current month, newest first. */
function availableMonths(now: Date) {
  const out: string[] = [];
  let y = 2025, m = 1;
  while (y < now.getFullYear() || (y === now.getFullYear() && m <= now.getMonth() + 1)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out.reverse();
}
const monthLabel = (ym: string) => {
  const [y, m] = ym.split("-");
  return new Date(Number(y), Number(m) - 1).toLocaleString("en", { month: "short", year: "numeric" });
};
const fmt = (v: number | null) => (v === null ? "—" : Number.isInteger(v) ? String(v) : v.toFixed(1));

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-zinc-500">{label}</dt>
      <dd className="mt-0.5 text-sm">{children || "—"}</dd>
    </div>
  );
}

async function Profile({ params, searchParams }: Pick<PageProps<"/profile/[id]">, "params" | "searchParams">) {
  await connection();
  const session = await requireSession();
  const { id } = await params;
  const sp = await searchParams;

  const months = availableMonths(new Date());
  const from = months.includes(one(sp.from)) ? one(sp.from) : (months[2] ?? months[0]);
  const to = months.includes(one(sp.to)) ? one(sp.to) : months[0];
  const range = from <= to ? { from, to } : { from: to, to: from };

  let data;
  try {
    data = await Promise.all([
      getProfile(session, id),
      getTimesheetSummary(session, id, range.from, range.to),
      listTaskEntries(session, { employeeId: id, limit: 15 }),
    ]);
  } catch (e) {
    if (e instanceof DataError && (e.code === "forbidden" || e.code === "not_found")) notFound();
    throw e;
  }
  const [p, summary, recent] = data;
  const msg = one(sp.msg);
  const cols: { key: keyof SummaryRow; label: string }[] = [
    { key: "unityHrs", label: "Unity hrs" }, { key: "clientHrs", label: "Client hrs" },
    { key: "wfoDays", label: "WFO days" }, { key: "wfoAvgHrs", label: "WFO avg hrs/day" },
    { key: "leaveDays", label: "Leave days" }, { key: "abDays", label: "Absent days" },
  ];
  const location = [p.baseLocation, p.workLocation].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);

  return (
    <div className="grid gap-5">
      <header>
        <h1 className="text-2xl font-semibold">{p.name}</h1>
        <p className="text-sm text-zinc-500">{p.designation ?? "—"} · {p.status}{p.isSelf && " · this is you"}</p>
      </header>
      {msg && <p role="status" className="rounded-md bg-zinc-100 p-3 text-sm dark:bg-zinc-800">{msg}</p>}

      <section className={card}>
        <h2 className="mb-3 border-b border-zinc-100 pb-1 text-xs font-semibold uppercase tracking-wider text-zinc-400 dark:border-zinc-800">Details</h2>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Detail label="Email">{p.email}</Detail>
          <Detail label="Phone">{p.phone}</Detail>
          <Detail label="Location">{location.join(" / ")}</Detail>
          <Detail label="Account">{p.account}</Detail>
          <Detail label="Projects">{p.streams.map((s) => s.name).join(", ")}</Detail>
          <Detail label="Reporting manager">{p.reportingManager?.name}</Detail>
          <Detail label="Delivery manager">{p.deliveryManagers.map((d) => d.name).join(", ")}</Detail>
          {p.billingType && <Detail label="Billing type">{p.billingType}</Detail>}
        </dl>
        {p.isSelf && (
          <form action={savePhone} className="mt-5 flex flex-wrap items-end gap-2 border-t border-zinc-100 pt-4 dark:border-zinc-800">
            <label className="grid gap-1 text-xs text-zinc-500">Your phone number
              <input name="phone" defaultValue={p.phone ?? ""} placeholder="+91 98765 43210" className={`w-56 ${field}`} />
            </label>
            <button className="rounded-md bg-black px-4 py-2 text-sm text-white dark:bg-white dark:text-black">Save</button>
            <span className="text-xs text-zinc-500">Visible to your managers. Leave empty to remove.</span>
          </form>
        )}
      </section>

      <section className={card}>
        <h2 className="mb-3 border-b border-zinc-100 pb-1 text-xs font-semibold uppercase tracking-wider text-zinc-400 dark:border-zinc-800">Timesheet &amp; attendance (Unity / client)</h2>
        <form className="mb-4 flex flex-wrap items-end gap-3">
          {["from", "to"].map((name) => (
            <label key={name} className="grid gap-1 text-xs text-zinc-500">{name === "from" ? "From" : "To"}
              <select name={name} defaultValue={name === "from" ? range.from : range.to} className={field}>
                {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
              </select>
            </label>
          ))}
          <button className="rounded-md border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700">Show</button>
        </form>
        <div className="overflow-x-auto rounded-lg border border-zinc-100 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-800/50">
              <tr>
                <th className="px-3 py-2 text-left">Month</th>
                {cols.map((c) => <th key={c.key} className="px-3 py-2 text-right">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((r) => (
                <tr key={r.month} className="border-t border-zinc-100 dark:border-zinc-800">
                  <td className="px-3 py-2">{monthLabel(r.month)}</td>
                  {cols.map((c) => (
                    <td key={c.key} className="px-3 py-2 text-right tabular-nums">
                      {c.key === "abDays" && (r.abDays ?? 0) > 0 ? <span className="font-medium text-red-500">{r.abDays}</span>
                        : c.key === "wfoDays" && (r.wfoDays ?? 0) > 0 ? <span className="font-medium text-blue-500">{r.wfoDays}</span>
                        : fmt(r[c.key] as number | null)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-zinc-200 bg-zinc-50 font-semibold dark:border-zinc-700 dark:bg-zinc-800/50">
              <tr>
                <td className="px-3 py-2">Total</td>
                {cols.map((c) => <td key={c.key} className="px-3 py-2 text-right tabular-nums">{fmt(summary.total[c.key] as number | null)}</td>)}
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-2 text-xs text-zinc-500">A dash means no data was imported for that month.</p>
      </section>

      <section className={card}>
        <h2 className="mb-3 border-b border-zinc-100 pb-1 text-xs font-semibold uppercase tracking-wider text-zinc-400 dark:border-zinc-800">Recent portal task log</h2>
        {recent.length === 0 ? <p className="text-sm text-zinc-500">No entries logged in the portal.</p> : (
          <table className="w-full text-left text-sm">
            <tbody>
              {recent.map((r) => (
                <tr key={r.id} className="border-t border-zinc-100 first:border-0 dark:border-zinc-800">
                  <td className="py-1.5 pr-3 whitespace-nowrap">{r.workDate}</td>
                  <td className="pr-3">{r.projectName}</td>
                  <td className="pr-3">{r.description}</td>
                  <td className="text-right tabular-nums">{r.hours} h</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
