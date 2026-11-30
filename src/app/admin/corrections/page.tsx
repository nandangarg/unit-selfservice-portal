import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { listCorrections, validationProgress } from "@/lib/data/review";
import { decide } from "./actions";

export default function CorrectionsPage({ searchParams }: PageProps<"/admin/corrections">) {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 p-6">
      <h1 className="text-2xl font-semibold">Corrections and validation progress</h1>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        <Link href="/" className="underline">Back to dashboard</Link>
      </p>
      <Suspense fallback={<p className="mt-6 text-zinc-500">Loading…</p>}>
        <Corrections searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const FIELD: Record<string, string> = {
  manager: "Reports to", designation: "Designation", account: "Account",
  assignment_add: "Add stream", assignment_remove: "Remove stream",
};

async function Corrections({ searchParams }: Pick<PageProps<"/admin/corrections">, "searchParams">) {
  await connection();
  const session = await requireSession();
  if (session.role !== "admin" && session.role !== "du_head") notFound();
  const sp = await searchParams;
  const msg = typeof sp.msg === "string" ? sp.msg : null;
  const [progress, pending, history] = await Promise.all([
    validationProgress(session),
    listCorrections(session, { status: "pending", limit: 200 }),
    listCorrections(session, { status: "all", limit: 50 }),
  ]);
  const decided = history.filter((c) => c.status !== "pending");

  return (
    <>
      {msg && <p role="status" className="mt-4 rounded bg-zinc-100 p-2 text-sm dark:bg-zinc-800">{msg}</p>}

      <h2 className="mt-6 text-lg font-medium">Waiting for approval ({pending.length})</h2>
      {pending.length === 0 ? <p className="mt-2 text-sm text-zinc-500">Nothing pending.</p> : (
        <table className="mt-2 w-full text-left text-sm">
          <thead className="text-zinc-500"><tr><th className="py-1">Person</th><th>Change</th><th>HR says</th><th>Proposed</th><th>By</th><th>Decision</th></tr></thead>
          <tbody>
            {pending.map((c) => (
              <tr key={c.id} className="border-t align-top">
                <td className="py-1">{c.employeeName}</td>
                <td>{FIELD[c.field]}{c.comment && <div className="text-xs text-zinc-500">“{c.comment}”</div>}</td>
                <td>{c.hr || "—"}</td>
                <td><b>{c.proposed}</b></td>
                <td>{c.proposedBy}</td>
                <td>
                  <form action={decide} className="flex flex-wrap gap-1">
                    <input type="hidden" name="id" value={c.id} />
                    <input name="note" placeholder="Note (optional)" className="w-36 rounded border p-1 dark:bg-zinc-900" />
                    <button name="decision" value="approve" className="rounded border px-2">Approve</button>
                    <button name="decision" value="reject" className="rounded border px-2">Reject</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2 className="mt-8 text-lg font-medium">Validation progress by account</h2>
      <table className="mt-2 w-full text-left text-sm">
        <thead className="text-zinc-500"><tr><th className="py-1">Account</th><th>Active people</th><th>Confirmed</th><th>Flagged</th><th>Not reviewed</th></tr></thead>
        <tbody>
          {progress.map((p) => (
            <tr key={p.account} className="border-t"><td className="py-1">{p.account}</td><td>{p.total}</td><td>{p.confirmed}</td><td>{p.flagged}</td><td>{p.pending}</td></tr>
          ))}
        </tbody>
      </table>

      <h2 className="mt-8 text-lg font-medium">Recent decisions</h2>
      <ul className="mt-2 text-sm">
        {decided.map((c) => (
          <li key={c.id} className="border-t py-1">
            {c.employeeName}: {FIELD[c.field]} → <b>{c.proposed}</b> · {c.status} by {c.decidedBy ?? "sync"}
            {c.decisionNote && <> · “{c.decisionNote}”</>}
          </li>
        ))}
      </ul>
    </>
  );
}
