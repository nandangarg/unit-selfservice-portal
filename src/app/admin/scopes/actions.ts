"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session";
import { addDeliveryScope, removeDeliveryScope } from "@/lib/data/scopes";
import { DataError } from "@/lib/data/types";

async function run(fn: () => Promise<void>, ok: string) {
  let msg = ok;
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof DataError)) throw e;
    msg = e.message;
  }
  revalidatePath("/admin/scopes");
  redirect(`/admin/scopes?msg=${encodeURIComponent(msg)}`);
}

export async function addScope(formData: FormData) {
  const session = await requireSession();
  await run(() => addDeliveryScope(session, String(formData.get("email") ?? ""), String(formData.get("choice") ?? "")), "Scope added.");
}

export async function removeScope(formData: FormData) {
  const session = await requireSession();
  await run(() => removeDeliveryScope(session, String(formData.get("id") ?? "")), "Scope removed.");
}
