import { useQuery } from "@tanstack/react-query";
import { Bot, CloudOff, FileUp, LayoutDashboard, ListChecks, PieChart, Plus, Settings, ShieldCheck, ShoppingCart, Target } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { api, queuedCount } from "../lib/api";
import { onShare, receiveShare } from "../lib/compareActions";
import { ProfileMenu } from "./ProfileMenu";
import { TxForm } from "./TxForm";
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

// Phone bottom bar: Home, Spends, (+ Add), Plan, Ask. Visuals, Compare and Import are Home shortcuts; Settings is under the profile icon.
const MOBILE_NAV = ["/", "/transactions", "/plan", "/chat"].map((to) => NAV.find((n) => n.to === to)!);

export default function Layout() {
  const [q, setQ] = useState(queuedCount());
  const me = useQuery({ queryKey: ["me"], queryFn: () => api.get<{ is_admin: boolean; email?: string }>("/auth/me") });
  const [adding, setAdding] = useState(false); // phone bottom bar "+": the same Add spend form as Home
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
      <main className="relative flex-1 min-w-0 px-4 md:px-8 pt-5 pb-28 md:pb-10 safe-top main-top max-w-6xl mx-auto w-full">
        <ProfileMenu email={me.data?.email} isAdmin={me.data?.is_admin} />
        {q > 0 && <div className="md:hidden mb-3 mr-14 flex items-center gap-2 rounded-2xl bg-high/15 text-high px-3.5 py-2 text-xs"><CloudOff size={14} /> {q} change{q > 1 ? "s" : ""} waiting to sync</div>}
        <div className="page-host"><Outlet /></div>
      </main>
      {adding && <TxForm onClose={() => setAdding(false)} />}
      <nav aria-label="Main" className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-surface/95 backdrop-blur border-t border-line safe-bottom">
        <div className="grid grid-cols-5 items-center">
          {MOBILE_NAV.slice(0, 2).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx("flex flex-col items-center gap-1 py-2.5 text-[11px]", isActive ? "text-[#b6abff] font-semibold" : "text-muted")}>
              <n.icon size={22} />{n.label}
            </NavLink>
          ))}
          <div className="flex justify-center">
            <button type="button" aria-label="Add a spend or income" onClick={() => setAdding(true)}
              className="-mt-6 size-14 rounded-full border-4 border-ink bg-brand text-ink flex items-center justify-center shadow-lg shadow-brand/30 active:scale-95 transition">
              <Plus size={26} strokeWidth={2.6} />
            </button>
          </div>
          {MOBILE_NAV.slice(2).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx("flex flex-col items-center gap-1 py-2.5 text-[11px]", isActive ? "text-[#b6abff] font-semibold" : "text-muted")}>
              <n.icon size={22} />{n.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
