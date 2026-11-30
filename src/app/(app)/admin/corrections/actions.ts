"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session";
import { decideCorrection } from "@/lib/data/review";
import { DataError } from "@/lib/data/types";

export async function decide(formData: FormData) {
  const session = await requireSession();
  const decision = String(formData.get("decision") ?? "") === "approve" ? "approve" : "reject";
  let msg = decision === "approve" ? "Approved and applied." : "Rejected.";
  try {
    await decideCorrection(session, String(formData.get("id") ?? ""), decision, String(formData.get("note") ?? ""));
  } catch (e) {
    if (!(e instanceof DataError)) throw e;
    msg = e.message;
  }
  revalidatePath("/admin/corrections");
  redirect(`/admin/corrections?msg=${encodeURIComponent(msg)}`);
}
