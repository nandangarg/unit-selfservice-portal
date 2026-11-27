import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { auth, currentUser } from "@clerk/nextjs/server";
import { resolveSessionByEmail } from "@/lib/data/session";
import type { Session } from "@/lib/data/types";
import { devAuthEmail } from "./dev-bypass";

/**
 * Clerk user -> employee via the *verified* primary email (never Clerk
 * metadata). null = not signed in OR signed in but not entitled; callers use
 * requireSession() to tell those apart. Deduped per request, never cached
 * across requests so role changes apply immediately.
 */
const resolve = cache(
  async (): Promise<{ signedIn: boolean; session: Session | null }> => {
    const dev = devAuthEmail();
    if (dev) return { signedIn: true, session: await resolveSessionByEmail(dev) };

    const { userId } = await auth();
    if (!userId) return { signedIn: false, session: null };

    const user = await currentUser();
    const primary = user?.primaryEmailAddress;
    if (!primary || primary.verification?.status !== "verified") {
      return { signedIn: true, session: null };
    }
    return {
      signedIn: true,
      session: await resolveSessionByEmail(primary.emailAddress),
    };
  },
);

/** For pages/actions: redirects to sign-in or no-access, else returns the session. */
export async function requireSession(): Promise<Session> {
  const { signedIn, session } = await resolve();
  if (!signedIn) redirect("/sign-in");
  if (!session) redirect("/no-access");
  return session;
}
