"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session";
import { createTaskEntry } from "@/lib/data/tasks";
import { DataError } from "@/lib/data/types";

export async function logTask(formData: FormData) {
  // Re-authenticate and re-authorize inside the action; never trust the form.
  const session = await requireSession();
  let msg: string;
  try {
    const res = await createTaskEntry(session, {
      projectId: String(formData.get("projectId") ?? ""),
      workDate: String(formData.get("workDate") ?? ""),
      hours: Number(formData.get("hours")),
      description: String(formData.get("description") ?? ""),
    });
    msg = res.warning ? `Saved. ${res.warning}` : "Saved.";
  } catch (e) {
    if (!(e instanceof DataError)) throw e;
    msg = e.message;
  }
  revalidatePath("/");
  redirect(`/?msg=${encodeURIComponent(msg)}`);
}
