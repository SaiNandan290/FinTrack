import { useQuery } from "@tanstack/react-query";
import { Bot, CloudOff, FileUp, LayoutDashboard, ListChecks, PieChart, Settings, ShieldCheck, ShoppingCart, Target } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { api, queuedCount } from "../lib/api";
import { onShare, receiveShare } from "../lib/compareActions";
import { cx } from "./ui";

const NAV = [
  { to: "/", label: "Home", icon: LayoutDashboard, end: true },
  { to: "/transactions", label: "Spends", icon: ListChecks },
  { to: "/visualize", label: "Visuals", icon: PieChart },
  { to: "/plan", label: "Plan", icon: Target },
  { to: "/chat", label: "Ask", icon: Bot },
  { to: "/compare", label: "Compare", icon: ShoppingCart, desktopOnly: true },
  { to: "/import", label: "Import", icon: FileUp, desktopOnly: true },
  { to: "/settings", label: "Settings", icon: Settings, desktopOnly: true },
];

export default function Layout() {
  const [q, setQ] = useState(queuedCount());
  const me = useQuery({ queryKey: ["me"], queryFn: () => api.get<{ is_admin: boolean }>("/auth/me") });
  const nav = me.data?.is_admin ? [...NAV, { to: "/admin", label: "Admin", icon: ShieldCheck, desktopOnly: true }] : NAV;
  useEffect(() => { const t = setInterval(() => setQ(queuedCount()), 2000); return () => clearInterval(t); }, []);
  // Share -> FinTrack: something shared from another app opens the Compare page (only after login - this shell
  // is only shown to a signed-in user; until then the shared text waits in the phone's memory).
  const navigate = useNavigate();
  useEffect(() => {
    const check = async () => { if (await receiveShare()) navigate("/compare", { state: { n: Date.now() } }); };
    void check();
    return onShare(() => { void check(); });
  }, [navigate]);
  return (
    <div className="min-h-dvh md:flex">
      <aside className="hidden md:flex w-60 shrink-0 flex-col gap-1 p-5 sticky top-0 h-dvh">
        <div className="flex items-center gap-2.5 mb-6 px-2">
          <img src="/icon.svg" alt="" className="size-9" />
          <span className="font-display text-xl font-semibold">FinTrack</span>
        </div>
        {nav.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx("flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm transition", isActive ? "bg-raised text-text" : "text-muted hover:text-text hover:bg-surface")}>
            <n.icon size={18} /> {n.label}
          </NavLink>
        ))}
        {q > 0 && <div className="mt-auto flex items-center gap-2 rounded-2xl bg-high/15 text-high px-3.5 py-2.5 text-xs"><CloudOff size={14} /> {q} change{q > 1 ? "s" : ""} waiting to sync</div>}
      </aside>
      <main className="flex-1 min-w-0 px-4 md:px-8 pt-5 pb-28 md:pb-10 safe-top max-w-6xl mx-auto w-full">
        {q > 0 && <div className="md:hidden mb-3 flex items-center gap-2 rounded-2xl bg-high/15 text-high px-3.5 py-2 text-xs"><CloudOff size={14} /> {q} change{q > 1 ? "s" : ""} waiting to sync</div>}
        <Outlet />
      </main>
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-surface/95 backdrop-blur border-t border-line/70 safe-bottom">
        <div className="grid grid-cols-6">
          {NAV.filter((n) => !n.desktopOnly).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx("flex flex-col items-center gap-1 py-2.5 text-[11px]", isActive ? "text-brand" : "text-muted")}>
              <n.icon size={20} />{n.label}
            </NavLink>
          ))}
          <NavLink to="/settings" className={({ isActive }) => cx("flex flex-col items-center gap-1 py-2.5 text-[11px]", isActive ? "text-brand" : "text-muted")}><Settings size={20} />More</NavLink>
        </div>
      </nav>
    </div>
  );
}
