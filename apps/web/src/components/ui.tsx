import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { monthLabel, shiftMonth, currentMonth } from "../lib/format";
import { Priority, PRIORITY_COLOR } from "../lib/types";

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("rounded-3xl bg-surface/90 border border-line/60 p-5 max-md:rounded-[20px] max-md:bg-surface max-md:border-line max-md:p-4", className)}>{children}</section>;
}

export function Btn({ variant = "primary", className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" | "soft" }) {
  const v = {
    primary: "bg-brand text-ink hover:brightness-110 font-semibold",
    soft: "bg-raised text-text hover:bg-line",
    ghost: "text-muted hover:text-text hover:bg-raised",
    danger: "bg-critical/15 text-critical hover:bg-critical/25",
  }[variant];
  return <button {...p} className={cx("inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm transition disabled:opacity-50 disabled:pointer-events-none", v, className)} />;
}

const field = "w-full rounded-2xl bg-ink/70 border border-line/70 px-3.5 py-2.5 text-sm text-text placeholder:text-muted/70 focus:border-brand outline-none";
export const Input = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(field, p.className)} />;
export const Select = (p: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(field, p.className)} />;
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm text-muted">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted/80">{hint}</span>}
    </label>
  );
}

export function PriorityBadge({ p, onClick }: { p: Priority; onClick?: () => void }) {
  const c = PRIORITY_COLOR[p];
  return (
    <span onClick={onClick} className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium", onClick && "cursor-pointer")} style={{ background: `${c}22`, color: c }}>
      <i className="size-1.5 rounded-full" style={{ background: c }} />
      {p}
    </span>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-surface border border-line p-6 safe-bottom">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-xl font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="p-2 -mr-2 text-muted hover:text-text"><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const Empty = ({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) => (
  <div className="text-center py-10 space-y-2">
    <p className="font-display text-lg">{title}</p>
    {hint && <p className="text-sm text-muted max-w-sm mx-auto">{hint}</p>}
    {action && <div className="pt-2">{action}</div>}
  </div>
);

export const Skeleton = ({ className }: { className?: string }) => <div className={cx("animate-pulse rounded-2xl bg-raised/70", className)} />;

// ---- month selection shared across tabs
const MonthCtx = createContext<{ month: string; setMonth: (m: string) => void }>({ month: currentMonth(), setMonth: () => {} });
export const useMonth = () => useContext(MonthCtx);
export function MonthProvider({ children }: { children: ReactNode }) {
  const [month, setMonth] = useState(currentMonth());
  return <MonthCtx.Provider value={{ month, setMonth }}>{children}</MonthCtx.Provider>;
}
/** Phone Home: the month as small text with arrows under the title (same month state as MonthNav). */
export function MonthNavCompact() {
  const { month, setMonth } = useMonth();
  return (
    <div className="flex items-center gap-0.5 text-[13px] text-muted -ml-1.5">
      <button className="w-7 h-7 grid place-items-center rounded-lg hover:bg-raised" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month"><ChevronLeft size={16} /></button>
      <span className="num">{monthLabel(month)}</span>
      <button className="w-7 h-7 grid place-items-center rounded-lg hover:bg-raised" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month"><ChevronRight size={16} /></button>
    </div>
  );
}

export function MonthNav() {
  const { month, setMonth } = useMonth();
  return (
    <div className="inline-flex items-center gap-1 rounded-2xl bg-surface/90 border border-line/60 p-1">
      <button className="p-2 rounded-xl hover:bg-raised" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month"><ChevronLeft size={18} /></button>
      <span className="min-w-32 text-center text-sm font-medium num">{monthLabel(month)}</span>
      <button className="p-2 rounded-xl hover:bg-raised" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month"><ChevronRight size={18} /></button>
    </div>
  );
}

// ---- toasts
type Toast = { id: number; text: string; kind: "ok" | "err" | "info" };
const ToastCtx = createContext<(text: string, kind?: Toast["kind"]) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: Toast["kind"] = "ok") => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s, { id, text, kind }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed z-[60] left-1/2 -translate-x-1/2 bottom-24 md:bottom-6 space-y-2 w-[min(92vw,26rem)]" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx("rounded-2xl px-4 py-3 text-sm shadow-xl border", t.kind === "err" ? "bg-critical/20 border-critical/40" : t.kind === "info" ? "bg-raised border-line" : "bg-low/15 border-low/40")}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
