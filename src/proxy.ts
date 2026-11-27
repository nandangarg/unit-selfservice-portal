import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { clerkMiddleware } from "@clerk/nextjs/server";
import { devAuthEmail } from "@/lib/auth/dev-bypass";

// Makes Clerk's auth() available to server code. Deliberately does NOT protect
// routes: path-matched auth is not a security boundary (and Clerk deprecates
// it). requireSession() in src/lib/auth redirects, and every data function in
// src/lib/data/** re-checks session and scope.
const clerk = clerkMiddleware();

export default function proxy(req: NextRequest, evt: NextFetchEvent) {
  if (devAuthEmail()) return NextResponse.next();
  return clerk(req, evt);
}

export const config = {
  matcher: [
    // Skip Next internals and static files; always run for API/trpc routes.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
