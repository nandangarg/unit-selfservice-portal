import { Suspense } from "react";
import { connection } from "next/server";
import { logTask } from "./actions";
import { requireSession } from "@/lib/auth/session";
import { listMyProjects, listTaskEntries, type TaskRow } from "@/lib/data/tasks";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <main className="mx-auto w-full max-w-4xl p-6">
      <h1 className="text-2xl font-semibold">Daily task log</h1>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        Log what you worked on. An entry identical to one you already logged (same project, date, hours and
        description) is rejected, so nothing is counted twice.
      </p>
      <Suspense fallback={<p className="mt-6 text-zinc-500">Loading…</p>}>
        <TaskLog searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const field = "rounded-md border border-zinc-300 bg-white p-2 dark:border-zinc-700 dark:bg-zinc-900";

async function TaskLog({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  await connection(); // always per-request: authenticated, role-scoped data
  const session = await requireSession();
  const { msg } = await searchParams;
  const [projects, rows] = await Promise.all([
    listMyProjects(session),
    listTaskEntries(session, { employeeId: session.employeeId, limit: 100 }),
  ]);
  const today = new Date().toISOString().slice(0, 10);

  const byDate = new Map<string, TaskRow[]>();
  for (const r of rows) byDate.set(r.workDate, [...(byDate.get(r.workDate) ?? []), r]);

  return (
    <>
      {typeof msg === "string" && (
        <p role="status" className="mt-4 rounded-md bg-zinc-100 p-3 text-sm dark:bg-zinc-800">{msg}</p>
      )}

      {projects.length > 0 ? (
        <form action={logTask} className="mt-6 grid gap-3 rounded-xl border border-zinc-200 bg-white p-4 sm:grid-cols-3 dark:border-zinc-800 dark:bg-zinc-900">
          <label className="grid gap-1 text-sm">Project
            <select name="projectId" required className={field}>
              {projects.map((p) => <option key={p.projectId} value={p.projectId}>{p.name}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">Date
            <input name="workDate" type="date" defaultValue={today} required className={field} />
          </label>
          <label className="grid gap-1 text-sm">Hours
            <input name="hours" type="number" step="0.25" min="0.25" max="24" required className={field} />
          </label>
          <label className="grid gap-1 text-sm sm:col-span-3">Description
            <input name="description" required maxLength={2000} className={field} />
          </label>
          <button className="rounded-md bg-black px-4 py-2 text-white sm:col-span-3 dark:bg-white dark:text-black">Log time</button>
        </form>
      ) : (
        <p className="mt-6 rounded-md bg-zinc-100 p-3 text-sm dark:bg-zinc-800">
          You have no project assignment to log time against yet.
        </p>
      )}

      <h2 className="mt-8 text-lg font-medium">Your recent entries</h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-zinc-500">Nothing logged yet.</p>
      ) : (
        [...byDate.entries()].map(([date, list]) => {
          const total = list.reduce((s, r) => s + r.hours, 0);
          return (
            <section key={date} className="mt-4 overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              <header className="flex items-center justify-between bg-zinc-50 px-4 py-2 text-sm dark:bg-zinc-800/50">
                <span className="font-medium">{date}</span>
                <span className={total > 12 ? "font-medium text-amber-600" : "text-zinc-500"}>{total} h{total > 12 ? " (over 12h)" : ""}</span>
              </header>
              <table className="w-full text-left text-sm">
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id} className="border-t border-zinc-100 dark:border-zinc-800">
                      <td className="px-4 py-2">{r.projectName}</td>
                      <td className="px-2">{r.description}</td>
                      <td className="px-2 text-right tabular-nums">{r.hours} h</td>
                      <td className="px-4 text-zinc-500">{r.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          );
        })
      )}
    </>
  );
}
