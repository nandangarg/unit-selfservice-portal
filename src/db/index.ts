import "server-only";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";

// Local dev falls back to a SQLite file (npm run db:local). Anything built for
// production (including Vercel previews) must point at Turso explicitly.
const url =
  process.env.TURSO_DATABASE_URL ??
  (process.env.NODE_ENV === "production" ? undefined : "file:./local-dev.db");
if (!url) throw new Error("TURSO_DATABASE_URL is not set");

// Server-only. Import this only from src/lib/data/** (enforced by ESLint).
export const db = drizzle(
  createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN }),
  { schema },
);
