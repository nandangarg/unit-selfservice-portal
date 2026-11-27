import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { listEmployeeRoles } from "@/lib/data/roles";
import { ROLES } from "@/lib/data/types";
import { saveRole } from "./actions";

export default function RolesPage({ searchParams }: PageProps<"/admin/roles">) {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 p-6">
      <h1 className="text-2xl font-semibold">Roles</h1>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        <Link href="/" className="underline">Back to dashboard</Link>
      </p>
      <Suspense fallback={<p className="mt-6 text-zinc-500">Loading…</p>}>
        <Roles searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Roles({ searchParams }: Pick<PageProps<"/admin/roles">, "searchParams">) {
  await connection();
  const session = await requireSession();
  if (session.role !== "admin") notFound();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const msg = typeof sp.msg === "string" ? sp.msg : null;
  const rows = await listEmployeeRoles(session, { q, limit: 100 });

  return (
    <>
      <form className="mt-4 flex gap-2">
        <input name="q" defaultValue={q} placeholder="Search name or email" className="w-72 rounded border p-2 dark:bg-zinc-900" />
        <button className="rounded border px-3">Search</button>
      </form>
      {msg && <p role="status" className="mt-4 rounded bg-zinc-100 p-2 text-sm dark:bg-zinc-800">{msg}</p>}
      <p className="mt-3 text-xs text-zinc-500">Showing up to 100 matches. No role = no access.</p>
      <table className="mt-2 w-full text-left text-sm">
        <thead className="text-zinc-500">
          <tr><th className="py-1">Name</th><th>Email</th><th>Status</th><th>Role</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.employeeId} className="border-t">
              <td className="py-1">{r.name}</td>
              <td>{r.email}</td>
              <td>{r.status}</td>
              <td>
                <form action={saveRole} className="flex gap-2">
                  <input type="hidden" name="employeeId" value={r.employeeId} />
                  <input type="hidden" name="q" value={q} />
                  <select
                    name="role"
                    defaultValue={r.role ?? "none"}
                    disabled={r.employeeId === session.employeeId}
                    className="rounded border p-1 dark:bg-zinc-900"
                  >
                    <option value="none">no access</option>
                    {ROLES.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                  <button disabled={r.employeeId === session.employeeId} className="rounded border px-2">Save</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
