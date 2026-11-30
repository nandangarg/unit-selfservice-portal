import { Suspense } from "react";
import { connection } from "next/server";
import { Sidebar, type NavGroup } from "@/components/Sidebar";
import { requireSession } from "@/lib/auth/session";
import { canReview } from "@/lib/data/review";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-zinc-50 dark:bg-black">
      {/* Reads the session (request time), so it streams behind a boundary. */}
      <Suspense fallback={<aside className="h-screen w-60 shrink-0 border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950" />}>
        <SidebarForUser />
      </Suspense>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

async function SidebarForUser() {
  await connection();
  const session = await requireSession();
  const reviewer = await canReview(session);
  const isAdmin = session.role === "admin";
  const approver = isAdmin || session.role === "du_head";

  const groups: NavGroup[] = [
    {
      label: "Me",
      items: [
        { href: `/profile/${session.employeeId}`, label: "Profile", icon: "user" },
        { href: "/", label: "Daily task log", icon: "clock" },
      ],
    },
    {
      label: "People",
      items: [
        { href: "/team", label: "Team", icon: "team" },
        ...(reviewer ? [{ href: "/review", label: "Review data", icon: "check" as const }] : []),
      ],
    },
  ];
  if (approver || isAdmin) {
    groups.push({
      label: "Admin",
      items: [
        ...(approver ? [{ href: "/admin/corrections", label: "Corrections", icon: "inbox" as const }] : []),
        ...(isAdmin
          ? [
              { href: "/admin/roles", label: "Roles", icon: "shield" as const },
              { href: "/admin/scopes", label: "Delivery scopes", icon: "map" as const },
            ]
          : []),
      ],
    });
  }
  return <Sidebar groups={groups} user={{ name: session.name, role: session.role }} />;
}
