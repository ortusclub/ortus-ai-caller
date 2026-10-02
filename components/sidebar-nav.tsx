"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

// New campaign isn't here: the campaigns page has it as its primary button, and a numbered
// list of two made the nav read like steps in a wizard.
const ITEMS = [
  { label: "Campaigns", href: "/", match: (p: string) => p === "/" || p.startsWith("/campaigns") },
  { label: "Replies", href: "/replies", match: (p: string) => p.startsWith("/replies") },
];

export function SidebarNav() {
  const pathname = usePathname();
  const waiting = useWaitingReplies();
  return (
    <nav className="px-3 py-6 space-y-1">
      <div className="label px-4 pb-2" style={{ letterSpacing: "0.18em" }}>
        Navigation
      </div>
      {ITEMS.map((it) => {
        const active = it.match(pathname);
        return (
          <Link
            key={it.href}
            href={it.href}
            className={`flex items-center gap-3 rounded-[10px] border px-4 py-2.5 text-[0.72rem] uppercase tracking-[0.14em] transition ${
              active
                ? "border-gold bg-gold-tint font-semibold opacity-100"
                : "border-transparent opacity-80 hover:opacity-100 hover:bg-hairline-soft"
            }`}
          >
            {it.label}
            {it.href === "/replies" && waiting > 0 && (
              <span
                className="ml-auto rounded-full px-2 py-0.5 text-[0.62rem] tabular-nums font-semibold"
                style={{ background: "var(--gold)", color: "#0a0a0a" }}
                title={`${waiting} conversation${waiting === 1 ? "" : "s"} waiting on a reply`}
              >
                {waiting}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

/** How many conversations are waiting on us, refreshed while the app is open. */
function useWaitingReplies(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const res = await fetch("/api/replies?count=1", { cache: "no-store" });
        if (!res.ok) return;
        const j = await res.json();
        if (live) setN(Number(j.needs) || 0);
      } catch {}
    };
    const t = setTimeout(load, 0);
    const i = setInterval(load, 60_000);
    return () => {
      live = false;
      clearTimeout(t);
      clearInterval(i);
    };
  }, []);
  return n;
}

/** Dark / Light toggle, same storage key as the Outreach app ('ortus-theme'). */
export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  // localStorage is the truth; the attribute is only how the CSS reads it. Re-assert it
  // after hydration: the pre-paint script sets an attribute React never rendered, and if
  // hydration bails out React rebuilds the document from its own tree without it — which
  // is how a refresh could land you back in light.
  useEffect(() => {
    const t = setTimeout(() => {
      let saved: string | null = null;
      try {
        saved = localStorage.getItem("ortus-theme");
      } catch {}
      const isDark = saved === "dark";
      document.documentElement.dataset.theme = isDark ? "dark" : "light";
      setDark(isDark);
    }, 0);
    return () => clearTimeout(t);
  }, []);
  function set(next: boolean) {
    setDark(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    try {
      localStorage.setItem("ortus-theme", next ? "dark" : "light");
    } catch {}
  }
  const btn = (on: boolean) =>
    `rounded-full border py-2 text-[0.65rem] uppercase tracking-[0.16em] transition ${
      on ? "border-ink opacity-100" : "border-hairline opacity-55 hover:opacity-80"
    }`;
  return (
    <div className="grid grid-cols-2 gap-2">
      <button type="button" className={btn(dark)} onClick={() => set(true)}>
        Dark
      </button>
      <button type="button" className={btn(!dark)} onClick={() => set(false)}>
        Light
      </button>
    </div>
  );
}
