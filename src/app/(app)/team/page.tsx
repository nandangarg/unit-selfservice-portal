import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { canSeeBilling, listTeam, teamFilterOptions, type TeamFilters } from "@/lib/data/people";

export default function TeamPage({ searchParams }: PageProps<"/team">) {
  return (
    <main className="mx-auto w-full max-w-7xl p-6">
      <h1 className="text-2xl font-semibold">Team</h1>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">Everyone in your hierarchy. Select a name to open their profile.</p>
      <Suspense fallback={<p className="mt-6 text-zinc-500">Loading…</p>}>
        <Team searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const field = "rounded-md border border-zinc-300 bg-white p-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

async function Team({ searchParams }: Pick<PageProps<"/team">, "searchParams">) {
  await connection();
  const session = await requireSession();
  const sp = await searchParams;
  const status = ["active", "inactive", "all"].includes(one(sp.status)) ? (one(sp.status) as TeamFilters["status"]) : "active";
  const f: TeamFilters = {
    q: one(sp.q), account: one(sp.account), stream: one(sp.stream), manager: one(sp.manager), billing: one(sp.billing), status,
  };
  const [rows, opts, billing] = await Promise.all([listTeam(session, f), teamFilterOptions(session), canSeeBilling(session)]);

  return (
    <>
      <form className="mt-4 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs text-zinc-500">Search
          <input name="q" defaultValue={f.q} placeholder="Name or email" className={`w-56 ${field}`} />
        </label>
        <label className="grid gap-1 text-xs text-zinc-500">Account
          <select name="account" defaultValue={f.account} className={field}>
            <option value="">All accounts</option>
            {opts.accounts.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-zinc-500">Project / stream
          <select name="stream" defaultValue={f.stream} className={`max-w-56 ${field}`}>
            <option value="">All projects</option>
            {opts.streams.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-zinc-500">Reports to
          <select name="manager" defaultValue={f.manager} className={`max-w-56 ${field}`}>
            <option value="">All managers</option>
            {opts.managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-zinc-500">Status
          <select name="status" defaultValue={status} className={field}>
            <option value="active">Active only</option><option value="inactive">Inactive</option><option value="all">All</option>
          </select>
        </label>
        {billing && (
          <label className="grid gap-1 text-xs text-zinc-500">Billing type
            <select name="billing" defaultValue={f.billing} className={field}>
              <option value="">All</option>
              {opts.billing.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
        )}
        <button className="rounded-md bg-black px-4 py-2 text-sm text-white dark:bg-white dark:text-black">Filter</button>
        <Link href="/team" className="px-2 py-2 text-sm underline">Reset</Link>
      </form>

      <p className="mt-4 text-sm text-zinc-500">{rows.length} {rows.length === 1 ? "person" : "people"}{rows.length === 500 ? " (showing the first 500; narrow the filters)" : ""}</p>
      <div className="mt-2 overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-800/50">
            <tr>
              <th className="px-4 py-2">Name</th><th>Designation</th><th>Account</th><th>Projects</th><th>Reports to</th><th>Location</th>
              {billing && <th>Billing</th>}<th className="pr-4">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.employeeId} className="border-t border-zinc-100 align-top dark:border-zinc-800">
                <td className="px-4 py-2">
                  <Link href={`/profile/${r.employeeId}`} className="font-medium underline-offset-2 hover:underline">{r.name}</Link>
                  <div className="text-xs text-zinc-500">{r.email}</div>
                </td>
                <td className="pr-2">{r.designation ?? "—"}</td>
                <td className="pr-2">{r.account ?? "—"}</td>
                <td className="max-w-56 pr-2">{r.streams ?? "—"}</td>
                <td className="pr-2">{r.managerName ?? "—"}</td>
                <td className="pr-2">{[r.baseLocation, r.workLocation].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" / ") || "—"}</td>
                {billing && <td className="pr-2">{r.billingType ?? "—"}</td>}
                <td className="pr-4">{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-4 text-sm text-zinc-500">Nobody matches these filters.</p>}
      </div>
    </>
  );
}
