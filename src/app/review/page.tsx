import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { canReview, listCorrections, listReviewQueue, reviewSummary } from "@/lib/data/review";
import { reviewAction } from "./actions";

export default function ReviewPage({ searchParams }: PageProps<"/review">) {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 p-6">
      <h1 className="text-2xl font-semibold">Review data</h1>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        <Link href="/" className="underline">Back to dashboard</Link>
      </p>
      <Suspense fallback={<p className="mt-6 text-zinc-500">Loading…</p>}>
        <Review searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const inputCls = "rounded border p-1 dark:bg-zinc-900";

async function Review({ searchParams }: Pick<PageProps<"/review">, "searchParams">) {
  await connection();
  const session = await requireSession();
  if (!(await canReview(session))) notFound();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const msg = typeof sp.msg === "string" ? sp.msg : null;
  const st = ["pending", "confirmed", "flagged"].includes(String(sp.status)) ? (sp.status as "pending" | "confirmed" | "flagged") : "all";
  const [rows, sum, mine] = await Promise.all([
    listReviewQueue(session, { q, status: st, limit: 100 }),
    reviewSummary(session),
    session.role === "admin" || session.role === "du_head" ? Promise.resolve([]) : listCorrections(session, { status: "all", limit: 20 }),
  ]);

  return (
    <>
      <p className="mt-3 text-sm">
        {sum.total} people in your scope · <b>{sum.confirmed}</b> confirmed · <b>{sum.flagged}</b> flagged · <b>{sum.pending}</b> not reviewed yet
      </p>
      <p className="mt-1 text-xs text-zinc-500">
        Values come from HR data. Confirm what is right, flag what is not, or propose a change; a proposed change is applied only after an admin approves it.
      </p>
      <form className="mt-4 flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Search name or email" className={`w-64 ${inputCls}`} />
        <select name="status" defaultValue={st} className={inputCls}>
          <option value="all">all</option><option value="pending">not reviewed</option>
          <option value="confirmed">confirmed</option><option value="flagged">flagged</option>
        </select>
        <button className="rounded border px-3">Filter</button>
      </form>
      {msg && <p role="status" className="mt-4 rounded bg-zinc-100 p-2 text-sm dark:bg-zinc-800">{msg}</p>}

      <table className="mt-4 w-full text-left text-sm">
        <thead className="text-zinc-500">
          <tr><th className="py-1">Person</th><th>Designation</th><th>Account</th><th>Reports to</th><th>Streams</th><th>Review</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.employeeId} className="border-t align-top">
              <td className="py-1">{r.name}<div className="text-xs text-zinc-500">{r.email}</div></td>
              <td>{r.designation ?? "—"}</td>
              <td>{r.account ?? "—"}</td>
              <td>{r.managerName ?? "—"}</td>
              <td className="max-w-56">{r.streams ?? "—"}</td>
              <td className="min-w-72">
                <div className="text-xs">
                  {r.lastStatus ? <b>{r.lastStatus}</b> : "not reviewed"}
                  {r.lastComment && <> · “{r.lastComment}”</>}
                  {r.pending > 0 && <> · {r.pending} change(s) awaiting approval</>}
                </div>
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs underline">Act</summary>
                  <form action={reviewAction} className="mt-1 grid gap-1">
                    <input type="hidden" name="employeeId" value={r.employeeId} />
                    <input type="hidden" name="q" value={q} />
                    <input type="hidden" name="status" value={st === "all" ? "" : st} />
                    <select name="action" className={inputCls} defaultValue="confirm">
                      <option value="confirm">Confirm as correct</option>
                      <option value="flag">Flag (explain below)</option>
                      <option value="manager">Propose manager (value: their email)</option>
                      <option value="designation">Propose designation</option>
                      <option value="account">Propose account</option>
                      <option value="assignment_add">Propose adding a stream</option>
                      <option value="assignment_remove">Propose removing a stream</option>
                    </select>
                    <input name="value" placeholder="New value (for proposals)" className={inputCls} />
                    <input name="comment" placeholder="Comment" maxLength={1000} className={inputCls} />
                    <button className="rounded border px-2 py-1">Submit</button>
                  </form>
                </details>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="mt-2 text-sm text-zinc-500">Nobody matches.</p>}

      {mine.length > 0 && (
        <>
          <h2 className="mt-8 text-lg font-medium">Your recent proposals</h2>
          <ul className="mt-2 text-sm">
            {mine.map((c) => (
              <li key={c.id} className="border-t py-1">
                {c.employeeName}: {c.field.replace("_", " ")} → <b>{c.proposed}</b> · {c.status}
                {c.decisionNote && <> · “{c.decisionNote}”</>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
