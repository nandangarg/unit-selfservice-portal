"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session";
import { proposeCorrection, validateEmployee, type CorrectionField } from "@/lib/data/review";
import { DataError } from "@/lib/data/types";

const FIELDS = ["manager", "designation", "account", "assignment_add", "assignment_remove"];

export async function reviewAction(formData: FormData) {
  const session = await requireSession(); // scope is re-checked inside the data layer
  const employeeId = String(formData.get("employeeId") ?? "");
  const action = String(formData.get("action") ?? "");
  const value = String(formData.get("value") ?? "");
  const comment = String(formData.get("comment") ?? "");
  const q = String(formData.get("q") ?? "");
  const status = String(formData.get("status") ?? "");
  let msg = "Saved.";
  try {
    if (action === "confirm" || action === "flag") {
      await validateEmployee(session, employeeId, action === "confirm" ? "confirmed" : "flagged", comment);
    } else if (FIELDS.includes(action)) {
      await proposeCorrection(session, employeeId, action as CorrectionField, value, comment);
      msg = "Change proposed. It applies once an admin approves it.";
    } else {
      throw new DataError("Choose an action.", "invalid");
    }
  } catch (e) {
    if (!(e instanceof DataError)) throw e;
    msg = e.message;
  }
  revalidatePath("/review");
  const p = new URLSearchParams({ msg });
  if (q) p.set("q", q);
  if (status) p.set("status", status);
  redirect(`/review?${p}`);
}
