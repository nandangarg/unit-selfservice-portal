/**
 * Local-only stand-in for Clerk so the portal can run end to end without keys:
 * set DEV_AUTH_EMAIL=<an employee email from the seed>. Active ONLY when
 * NODE_ENV === "development" and not on Vercel; `next build`/`next start`
 * (and therefore every deployment) ignore it.
 */
export function devAuthEmail(): string | null {
  if (process.env.NODE_ENV !== "development") return null;
  if (process.env.VERCEL) return null;
  return process.env.DEV_AUTH_EMAIL?.trim() || null;
}
