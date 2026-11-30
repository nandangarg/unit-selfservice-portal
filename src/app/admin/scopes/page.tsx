import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { listDeliveryScopes, listScopeOptions } from "@/lib/data/scopes";
import { addScope, removeScope } from "./actions";

export default function ScopesPage({ searchParams }: PageProps<"/admin/scopes">) {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 p-6">
      <h1 className="text-2xl font-semibold">Delivery manager scopes</h1>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        <Link href="/" className="underline">Back to dashboard</Link>
      </p>
      <Suspense fallback={<p className="mt-6 text-zinc-500">Loading…</p>}>
        <Scopes searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Scopes({ searchParams }: Pick<PageProps<"/admin/scopes">, "searchParams">) {
  await connection();
  const session = await requireSession();
  if (session.role !== "admin") notFound();
  const sp = await searchParams;
  const msg = typeof sp.msg === "string" ? sp.msg : null;
  const [rows, opts] = await Promise.all([listDeliveryScopes(session), listScopeOptions(session)]);

  return (
    <>
      <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
        A delivery manager can review everyone in the accounts and streams listed here. Adding a scope also gives the
        person the <code>manager</code> role if they have no role yet.
      </p>
      {msg && <p role="status" className="mt-4 rounded bg-zinc-100 p-2 text-sm dark:bg-zinc-800">{msg}</p>}
      <form action={addScope} className="mt-4 flex flex-wrap gap-2">
        <input name="email" type="email" required placeholder="Delivery manager work email" className="w-72 rounded border p-2 dark:bg-zinc-900" />
        <select name="choice" required className="rounded border p-2 dark:bg-zinc-900">
          <optgroup label="Accounts">
            {opts.accounts.map((a) => <option key={a} value={`account:${a}`}>{a}</option>)}
          </optgroup>
          <optgroup label="Streams">
            {opts.streams.map((s) => <option key={s.projectId} value={`stream:${s.projectId}`}>{s.name} ({s.account ?? "-"})</option>)}
          </optgroup>
        </select>
        <button className="rounded bg-black px-4 text-white dark:bg-white dark:text-black">Add</button>
      </form>
      <table className="mt-6 w-full text-left text-sm">
        <thead className="text-zinc-500"><tr><th className="py-1">Delivery manager</th><th>Type</th><th>Responsible for</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t">
              <td className="py-1">{r.dmName}<div className="text-xs text-zinc-500">{r.dmEmail}</div></td>
              <td>{r.scopeType}</td>
              <td>{r.scopeLabel}</td>
              <td>
                <form action={removeScope}>
                  <input type="hidden" name="id" value={r.id} />
                  <button className="rounded border px-2">Remove</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="mt-2 text-sm text-zinc-500">No scopes yet.</p>}
    </>
  );
}
