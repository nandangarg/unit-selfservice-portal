import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { logTask } from "./actions";
import { requireSession } from "@/lib/auth/session";
import { canReview } from "@/lib/data/review";
import { listMyProjects, listTaskEntries } from "@/lib/data/tasks";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 p-6">
      <h1 className="text-2xl font-semibold">Unit Self-Service Portal</h1>
      <Suspense fallback={<p className="mt-6 text-zinc-500">Loading…</p>}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Dashboard({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  await connection(); // always per-request: authenticated, role-scoped data
  const session = await requireSession();
  const { msg } = await searchParams;
  const [projects, rows, reviewer] = await Promise.all([
    listMyProjects(session),
    listTaskEntries(session),
    canReview(session),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const showOwner = session.role !== "employee";

  return (
    <>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        {session.name} · {session.role}
        {reviewer && <> · <Link href="/review" className="underline">Review data</Link></>}
        {session.role === "admin" && (
          <>
            {" · "}<Link href="/admin/roles" className="underline">Manage roles</Link>
            {" · "}<Link href="/admin/scopes" className="underline">Delivery scopes</Link>
          </>
        )}
        {(session.role === "admin" || session.role === "du_head") && (
          <> · <Link href="/admin/corrections" className="underline">Corrections</Link></>
        )}
      </p>
      {typeof msg === "string" && (
        <p role="status" className="mt-4 rounded bg-zinc-100 p-2 text-sm dark:bg-zinc-800">
          {msg}
        </p>
      )}

      {projects.length > 0 && (
        <form action={logTask} className="mt-6 grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">
            Project
            <select name="projectId" required className="rounded border p-2 dark:bg-zinc-900">
              {projects.map((p) => (
                <option key={p.projectId} value={p.projectId}>{p.name}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Date
            <input name="workDate" type="date" defaultValue={today} required className="rounded border p-2 dark:bg-zinc-900" />
          </label>
          <label className="grid gap-1 text-sm">
            Hours
            <input name="hours" type="number" step="0.25" min="0.25" max="24" required className="rounded border p-2 dark:bg-zinc-900" />
          </label>
          <label className="grid gap-1 text-sm sm:col-span-2">
            Description
            <input name="description" required maxLength={2000} className="rounded border p-2 dark:bg-zinc-900" />
          </label>
          <button className="rounded bg-black px-4 py-2 text-white sm:col-span-2 dark:bg-white dark:text-black">
            Log time
          </button>
        </form>
      )}

      <h2 className="mt-8 text-lg font-medium">
        {session.role === "employee" ? "Your entries" : "Entries in your scope"}
      </h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-zinc-500">Nothing logged yet.</p>
      ) : (
        <table className="mt-2 w-full text-left text-sm">
          <thead className="text-zinc-500">
            <tr>
              <th className="py-1">Date</th>
              {showOwner && <th>Who</th>}
              <th>Project</th>
              <th>Hours</th>
              <th>Description</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="py-1">{r.workDate}</td>
                {showOwner && <td>{r.employeeName}</td>}
                <td>{r.projectName}</td>
                <td>{r.hours}</td>
                <td>{r.description}</td>
                <td>{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
