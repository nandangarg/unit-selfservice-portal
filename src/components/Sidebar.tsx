"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS };
export type NavGroup = { label: string; items: NavItem[] };

const p = (d: string) => <path d={d} strokeLinecap="round" strokeLinejoin="round" />;
const ICONS = {
  user: p("M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.5 20.25a7.5 7.5 0 0115 0"),
  clock: p("M12 6v6l4 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z"),
  team: p("M15 19.13a9.4 9.4 0 002.62.37 9.34 9.34 0 004.12-.95 4.13 4.13 0 00-7.53-2.5M15 19.13V19.12A6.38 6.38 0 008.62 13a6.38 6.38 0 00-6.37 6.12M15 19.13a11.9 11.9 0 01-6.38.62M12 7.5a3.37 3.37 0 11-6.75 0 3.37 3.37 0 016.75 0zm8.25 2.25a2.62 2.62 0 11-5.25 0 2.62 2.62 0 015.25 0z"),
  check: p("M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"),
  shield: p("M9 12.75L11.25 15 15 9.75M12 2.25l8.25 3v6c0 5-3.5 9-8.25 10.5C7.25 20.25 3.75 16.25 3.75 11.25v-6l8.25-3z"),
  map: p("M15 10.5a3 3 0 11-6 0 3 3 0 016 0zM19.5 10.5c0 7.14-7.5 11.25-7.5 11.25S4.5 17.64 4.5 10.5a7.5 7.5 0 1115 0z"),
  inbox: p("M2.25 13.5h3.86a2.25 2.25 0 012.01 1.24l.26.52a2.25 2.25 0 002.01 1.24h3.22a2.25 2.25 0 002.01-1.24l.26-.52a2.25 2.25 0 012.01-1.24h3.86M2.25 13.5V6.75A2.25 2.25 0 014.5 4.5h15a2.25 2.25 0 012.25 2.25v6.75M2.25 13.5v4.5a2.25 2.25 0 002.25 2.25h15a2.25 2.25 0 002.25-2.25v-4.5"),
} as const;

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="size-5 shrink-0" aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

const STORE = "portal-sidebar-collapsed";
const CHANGED = "portal-sidebar-changed";

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(CHANGED, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(CHANGED, cb);
  };
}
// "1" = collapsed. Saved choice wins; otherwise collapsed on small screens. Server renders expanded.
function snapshot() {
  try {
    return localStorage.getItem(STORE) ?? (window.matchMedia("(max-width: 767px)").matches ? "1" : "0");
  } catch {
    return "0";
  }
}

export function Sidebar({ groups, user }: { groups: NavGroup[]; user: { name: string; role: string } }) {
  const pathname = usePathname();
  const collapsed = useSyncExternalStore(subscribe, snapshot, () => "0") === "1";

  const toggle = () => {
    try { localStorage.setItem(STORE, collapsed ? "0" : "1"); } catch { /* storage unavailable */ }
    window.dispatchEvent(new Event(CHANGED));
  };

  const active = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

  return (
    <aside
      className={`sticky top-0 flex h-screen shrink-0 flex-col border-r border-zinc-200 bg-white transition-[width] dark:border-zinc-800 dark:bg-zinc-950 ${collapsed ? "w-14" : "w-60"}`}
    >
      <div className="flex h-14 items-center justify-between px-3">
        {!collapsed && <span className="truncate text-sm font-semibold">Unit Portal</span>}
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="size-5" aria-hidden>
            {collapsed ? p("M13.5 4.5L21 12l-7.5 7.5M3 12h18") : p("M10.5 19.5L3 12l7.5-7.5M21 12H3")}
          </svg>
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 pb-2" aria-label="Main">
        {groups.map((g) => (
          <div key={g.label} className="mt-3">
            {!collapsed && (
              <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">{g.label}</div>
            )}
            <ul className="grid gap-0.5">
              {g.items.map((i) => (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    title={collapsed ? i.label : undefined}
                    aria-current={active(i.href) ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-md px-2.5 py-2 text-sm ${
                      active(i.href)
                        ? "bg-zinc-900 font-medium text-white dark:bg-white dark:text-black"
                        : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    }`}
                  >
                    <Icon name={i.icon} />
                    {!collapsed && <span className="truncate">{i.label}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-zinc-200 p-3 text-xs dark:border-zinc-800">
        {collapsed ? (
          <div title={`${user.name} · ${user.role}`} className="mx-auto grid size-8 place-items-center rounded-full bg-zinc-200 font-medium dark:bg-zinc-800">
            {user.name.slice(0, 1)}
          </div>
        ) : (
          <>
            <div className="truncate font-medium">{user.name}</div>
            <div className="text-zinc-500">{user.role}</div>
          </>
        )}
      </div>
    </aside>
  );
}
