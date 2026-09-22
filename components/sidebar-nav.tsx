"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const ITEMS = [
  { n: "I.", label: "Campaigns", href: "/", match: (p: string) => p === "/" || (p.startsWith("/campaigns/") && p !== "/campaigns/new") },
  { n: "II.", label: "New campaign", href: "/campaigns/new", match: (p: string) => p === "/campaigns/new" },
];

export function SidebarNav() {
  const pathname = usePathname();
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
            <span className={`display text-base w-6 ${active ? "text-gold" : "text-gray"}`}>{it.n}</span>
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Dark / Light toggle, same storage key as the Outreach app ('ortus-theme'). */
export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDark(document.documentElement.classList.contains("theme-dark")), 0);
    return () => clearTimeout(t);
  }, []);
  function set(next: boolean) {
    setDark(next);
    document.documentElement.classList.toggle("theme-dark", next);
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
