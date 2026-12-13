import { LogOut, Settings, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { logout } from "../lib/api";

/** Phone only: profile icon (top right) with Settings, Admin area (admins) and Log out. Log out stays in Settings too. */
export function ProfileMenu({ email, isAdmin }: { email?: string; isAdmin?: boolean }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const loc = useLocation();
  const initial = (email?.trim()[0] ?? "?").toUpperCase();

  useEffect(() => { setOpen(false); }, [loc.pathname]);
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); btn.current?.focus(); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const items = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
        const i = items.indexOf(document.activeElement as HTMLElement);
        items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
        e.preventDefault();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const go = (to: string) => { setOpen(false); navigate(to); };
  const item = "flex w-full items-center gap-3 rounded-xl px-3 h-12 text-[15px] text-left hover:bg-brand/15 focus:bg-brand/15 outline-none";

  return (
    <div className="md:hidden">
      <button ref={btn} type="button" aria-label="Profile: settings and log out" aria-haspopup="menu" aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`absolute right-4 z-50 size-11 rounded-full border-2 bg-raised font-bold text-[15px] flex items-center justify-center ${open ? "border-brand ring-4 ring-brand/30" : "border-brand"}`}
        style={{ top: "calc(env(safe-area-inset-top) + 1rem)" }}>
        {initial}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-[rgba(8,6,22,0.62)]" onClick={() => setOpen(false)} aria-hidden="true" />
          <div ref={menu} role="menu" aria-label="Profile"
            className="absolute right-4 z-50 w-64 rounded-[18px] border border-[#4a438f] bg-raised p-2 shadow-2xl shadow-black/45"
            style={{ top: "calc(env(safe-area-inset-top) + 4.5rem)" }}>
            <div className="flex items-center gap-3 px-3 pt-2 pb-3 mb-1 border-b border-line">
              <span className="size-10 shrink-0 rounded-full bg-brand text-ink font-bold flex items-center justify-center">{initial}</span>
              <span className="min-w-0 flex flex-col"><b className="text-[15px] text-text">Signed in</b><span className="text-xs text-muted truncate">{email ?? ""}</span></span>
            </div>
            <button role="menuitem" type="button" className={item} onClick={() => go("/settings")}><Settings size={20} className="text-[#b6abff]" aria-hidden="true" />Settings</button>
            {isAdmin && <button role="menuitem" type="button" className={item} onClick={() => go("/admin")}><ShieldCheck size={20} className="text-[#b6abff]" aria-hidden="true" />Admin area</button>}
            <div className="my-1 h-px bg-line" />
            <button role="menuitem" type="button" className={`${item} text-[#ff8a9a]`} onClick={() => { setOpen(false); logout(); }}><LogOut size={20} aria-hidden="true" />Log out</button>
          </div>
        </>
      )}
    </div>
  );
}
