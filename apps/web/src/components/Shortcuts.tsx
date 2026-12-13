import { Bot, FileUp, PieChart, ShoppingCart, Target } from "lucide-react";
import { Link } from "react-router-dom";

const ITEMS = [
  { to: "/compare", label: "Compare", icon: ShoppingCart, accent: true },
  { to: "/visualize", label: "Visuals", icon: PieChart },
  { to: "/chat", label: "Ask", icon: Bot },
  { to: "/plan", label: "Plan", icon: Target },
  { to: "/import", label: "Import", icon: FileUp },
];

/** Phone only: a row of shortcuts on Home that scrolls sideways; the next one peeks in at the edge. */
export function Shortcuts() {
  return (
    <nav aria-label="Shortcuts" className="md:hidden -mx-4 px-4 scroll-px-4 flex gap-2.5 overflow-x-auto snap-x snap-mandatory no-scrollbar">
      {ITEMS.map((s) => (
        <Link key={s.to} to={s.to}
          className={`shrink-0 snap-start w-[104px] h-[72px] rounded-2xl p-3 flex flex-col justify-between backdrop-blur-sm border transition active:scale-[.98] ${s.accent ? "bg-low/12 border-low/35" : "bg-brand/12 border-muted/28"}`}>
          <s.icon size={22} className={s.accent ? "text-low" : "text-[#b6abff]"} aria-hidden="true" />
          <span className="text-sm font-semibold text-text">{s.label}</span>
        </Link>
      ))}
    </nav>
  );
}
