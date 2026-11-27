"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session";
import { setUserRole } from "@/lib/data/roles";
import { DataError, type Role } from "@/lib/data/types";

export async function saveRole(formData: FormData) {
  const session = await requireSession(); // re-auth inside the action; admin check is in the DAL
  const employeeId = String(formData.get("employeeId") ?? "");
  const raw = String(formData.get("role") ?? "");
  const q = String(formData.get("q") ?? "");
  let msg = "Saved.";
  try {
    await setUserRole(session, employeeId, raw === "none" ? null : (raw as Role));
  } catch (e) {
    if (!(e instanceof DataError)) throw e;
    msg = e.message;
  }
  revalidatePath("/admin/roles");
  redirect(`/admin/roles?msg=${encodeURIComponent(msg)}${q ? `&q=${encodeURIComponent(q)}` : ""}`);
}
