"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session";
import { setMyPhone } from "@/lib/data/people";
import { DataError } from "@/lib/data/types";

export async function savePhone(formData: FormData) {
  const session = await requireSession();
  let msg = "Phone saved.";
  try {
    await setMyPhone(session, String(formData.get("phone") ?? "")); // always the signed-in person's own
  } catch (e) {
    if (!(e instanceof DataError)) throw e;
    msg = e.message;
  }
  revalidatePath(`/profile/${session.employeeId}`);
  redirect(`/profile/${session.employeeId}?msg=${encodeURIComponent(msg)}`);
}
