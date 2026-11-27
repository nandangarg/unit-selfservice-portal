import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { devAuthEmail } from "@/lib/auth/dev-bypass";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Unit Self-Service Portal",
  description: "Time, learning and AI achievements for the unit.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const shell = (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {/* Clerk reads request data; keep it behind a boundary (Cache Components). */}
        <Suspense>{clerkWrapped(children)}</Suspense>
      </body>
    </html>
  );
  return shell;
}

function clerkWrapped(children: React.ReactNode) {
  // Local dev without Clerk keys (see src/lib/auth/dev-bypass.ts).
  if (devAuthEmail()) return children;
  return <ClerkProvider>{children}</ClerkProvider>;
}
