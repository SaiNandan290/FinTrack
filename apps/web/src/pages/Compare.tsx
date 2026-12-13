import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Copy, ExternalLink, Lightbulb, ShieldCheck, ShoppingCart, UtensilsCrossed } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Btn, Card, Input, Skeleton, cx, useToast } from "../components/ui";
import { api } from "../lib/api";
import { type Kind, parseShared, targetById, targetsFor } from "../lib/compare";
import { copyName, openTarget, pictureShareEnabled, setPictureShare, takeIncoming } from "../lib/compareActions";
import { inr } from "../lib/format";

interface Ctx {
  month: string; kind: Kind; category: string;
  budget: { limit: number | null; spent: number; left: number | null };
  platforms: { name: string; total: number; orders: number; average: number }[];
  platform_total: number; platform_orders: number; tips: string[];
}

// Phone Compare buttons: a coloured letter for each app (not their logos).
const BADGE: Record<string, [string, string, string]> = {
  blinkit: ["#f6d548", "#2b2400", "B"], zepto: ["#7b3fe4", "#ffffff", "Z"], instamart: ["#fc8019", "#2a1200", "S"],
  bigbasket: ["#84c225", "#142200", "bb"], jiomart: ["#4a8cff", "#001433", "J"], swiggy: ["#fc8019", "#2a1200", "S"],
  zomato: ["#e23744", "#ffffff", "Z"], magicpin: ["#ff3d6e", "#ffffff", "m"],
};

const LOOKS_SHARED = /https?:\/\/|\b(?:blinkit|zepto|instamart|swiggy|zomato|big\s?basket|jio\s?mart|magicpin)\b/i;

// A new share while this page is open remounts it (the shell navigates here with a fresh key).
export default function Compare() {
  const loc = useLocation();
  const key = (loc.state as { n?: number } | null)?.n ?? 0;
  return <CompareInner key={key} />;
}

function CompareInner() {
  const toast = useToast();
  const navigate = useNavigate();
  const shared = useMemo(() => takeIncoming(), []);
  const initial = useMemo(() => (shared && shared.text ? parseShared(shared.text) : null), [shared]);
  const pictureOnly = !!shared?.pictureOnly;
  const [pictures, setPictures] = useState<boolean | null>(null); // null = not on Android
  useEffect(() => { void pictureShareEnabled().then(setPictures); }, []);
  const [query, setQuery] = useState(initial?.query ?? "");
  const [kind, setKind] = useState<Kind>(initial?.kind ?? "grocery");
  const [source, setSource] = useState<string | null>(initial?.source ?? null);
  const [price, setPrice] = useState<number | null>(initial?.price ?? null);
  const ctx = useQuery({ queryKey: ["compare-context", kind], queryFn: () => api.get<Ctx>(`/compare/context?kind=${kind}`) });

  const sourceName = source ? targetById(source)?.name : null;
  const targets = targetsFor(kind, source);

  function applyPasted(text: string) {
    const p = parseShared(text);
    setQuery(p.query); setKind(p.kind); setSource(p.source); setPrice(p.price);
  }

  async function open(id: string) {
    const t = targetById(id);
    if (!t) return;
    try {
      const how = await openTarget(t, query);
      if (query.trim() && (!t.search || how === "app_home" || (t.pasteInApp && how === "app")))
        toast(`${t.name} opened. The name is copied, so tap search and paste it.`, "info");
    } catch {
      toast(`Couldn't open ${t.name}`, "err");
    }
  }

  const b = ctx.data?.budget;
  const used = b && b.limit ? Math.min(100, Math.round((b.spent / Math.max(b.limit, 1)) * 100)) : 0;

  return (
    <div className="space-y-5 max-w-3xl">
      <header className="md:hidden flex items-center gap-1 h-12">
        <button type="button" aria-label="Back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/"))} className="size-11 -ml-2.5 grid place-items-center rounded-xl text-text"><ArrowLeft size={22} /></button>
        <h1 className="font-display text-[20px] leading-7 font-bold whitespace-nowrap">Compare before you buy</h1>
      </header>
      <div className="hidden md:block">
      <div>
        <h1 className="font-display text-2xl font-semibold">Compare before you buy</h1>
        <p className="text-sm text-muted mt-1">Open the same item in other apps and check the price for your address, then decide with your budget in view.</p>
      </div>
      </div>
      {pictureOnly && (
        <Card className="border-high/40 text-sm">
          That share only had a picture, with no product name or link. In Blinkit (or the app you shared from), tap <b>Copy link</b> and paste it into the box below.
        </Card>
      )}
      <div className="md:hidden space-y-3.5">
        <div role="radiogroup" aria-label="What are you buying?" className="grid grid-cols-2 gap-1 p-1 rounded-[14px] bg-surface border border-line">
          {([["grocery", "Groceries"], ["food", "Food delivery"]] as const).map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k}
              onClick={() => { setKind(k); if (source && targetById(source)?.kind !== k) setSource(null); }}
              className={cx("h-10 rounded-[10px] text-sm transition", kind === k ? "bg-raised text-text font-semibold" : "text-muted")}>{label}</button>
          ))}
        </div>
        <div className="space-y-1.5">
          <label htmlFor="cmp-q-m" className="text-[13px] text-muted">{kind === "food" ? "Restaurant or dish" : "Item"}</label>
          <input id="cmp-q-m" value={query} maxLength={80} placeholder={kind === "food" ? "Meghana Foods" : "Amul Taaza toned milk 500 ml"}
            onChange={(e) => setQuery(e.target.value)}
            onPaste={(e) => { const t = e.clipboardData.getData("text"); if (LOOKS_SHARED.test(t)) { e.preventDefault(); applyPasted(t); } }}
            className="w-full h-12 px-3.5 rounded-[14px] border border-[#4a438f] bg-surface text-[15px] text-text placeholder:text-muted/70 outline-none focus:border-brand" />
          {sourceName ? (
            <div className="flex items-center gap-1.5 text-xs text-muted"><span className="px-2 py-0.5 rounded-lg bg-low/12 text-low">Shared from {sourceName}</span>{price ? <span>{inr(price)} in the shared message</span> : null}</div>
          ) : (
            <p className="text-xs text-muted">Tip: tap Share in any shopping or food app and pick FinTrack.</p>
          )}
        </div>
        <div className="space-y-2">
          <div className="text-[13px] text-muted">Check it on</div>
          <div className="grid grid-cols-2 gap-2">
            {targets.map((t) => {
              const [bg, fg, mark] = BADGE[t.id] ?? ["#6b6699", "#ffffff", t.name[0]];
              const sub = t.id === "instamart" ? "Instamart" : t.pasteInApp || !t.search ? "paste name" : null;
              const name = t.id === "instamart" ? "Swiggy" : t.name;
              return (
                <button key={t.id} type="button" onClick={() => open(t.id)}
                  className="h-14 px-3 rounded-[14px] bg-brand/12 border border-muted/28 flex items-center gap-2.5 text-left active:scale-[.98] transition">
                  <span className="size-[30px] shrink-0 rounded-[9px] grid place-items-center text-[13px] font-extrabold" style={{ background: bg, color: fg }} aria-hidden="true">{mark}</span>
                  <span className="flex-1 min-w-0 text-sm font-semibold leading-4">{name}{sub ? <><br /><span className="text-[11px] font-medium text-muted">{sub}</span></> : null}</span>
                  <ExternalLink size={16} className="text-muted shrink-0" aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <button type="button" onClick={async () => { const ok = await copyName(query); toast(ok ? "Name copied" : "Type a name first", ok ? "ok" : "err"); }}
            className="w-full h-11 rounded-[14px] border border-dashed border-[#4a438f] text-[#b6abff] text-sm flex items-center justify-center gap-2"><Copy size={16} aria-hidden="true" />Copy name</button>
        </div>
        <section className="rounded-[18px] bg-surface border border-line p-3.5 space-y-2.5">
          {ctx.isLoading ? <Skeleton className="h-24" /> : !ctx.data ? <p className="text-sm text-muted">Couldn't load your budget.</p> : (
            <>
              <div className="flex justify-between items-baseline gap-2">
                <b className="text-[15px]">{ctx.data.category} budget</b>
                {b && b.limit !== null
                  ? <span className="text-[13px]"><b className={cx("num", (b.left ?? 0) < 0 && "text-critical")}>{inr(b.left ?? 0)}</b> <span className="text-muted">left of {inr(b.limit)}</span></span>
                  : <Link to="/plan" className="text-[13px] text-brand">Set a budget</Link>}
              </div>
              {b && b.limit !== null
                ? <div className="h-2 rounded-full bg-raised overflow-hidden"><div className={cx("h-full rounded-full", used >= 100 ? "bg-critical" : used >= 80 ? "bg-high" : "bg-low")} style={{ width: `${used}%` }} /></div>
                : <p className="text-xs text-muted">Spent {inr(b?.spent ?? 0)} this month.</p>}
              <div className="h-px bg-line" />
              <div className="flex justify-between text-[13px]"><span className="text-muted">{kind === "food" ? "Food delivery" : "Quick commerce"} this month</span><b className="num">{inr(ctx.data.platform_total)} · {ctx.data.platform_orders} order{ctx.data.platform_orders === 1 ? "" : "s"}</b></div>
              {ctx.data.platforms.length === 0 ? <p className="text-xs text-muted">No payments to these apps recorded this month.</p> : (
                <div className="space-y-1 text-[13px]">
                  {ctx.data.platforms.map((p) => (
                    <div key={p.name} className="flex justify-between gap-3"><span>{p.name}</span><span className="text-muted num">{inr(p.total)} · {p.orders} · avg {inr(p.average)}</span></div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </div>
      <div className="hidden md:block space-y-5">

      <Card className="space-y-4">
        <div className="flex gap-2" role="group" aria-label="What are you buying?">
          {([["grocery", "Groceries", ShoppingCart], ["food", "Food delivery", UtensilsCrossed]] as const).map(([k, label, Icon]) => (
            <button key={k} type="button" onClick={() => { setKind(k); if (source && targetById(source)?.kind !== k) setSource(null); }}
              className={cx("flex items-center gap-2 rounded-2xl px-3.5 py-2 text-sm border transition", kind === k ? "bg-raised border-line text-text" : "border-transparent text-muted hover:text-text")}>
              <Icon size={16} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
        <div>
          <label htmlFor="cmp-q" className="text-sm text-muted">{kind === "food" ? "Restaurant or dish" : "Item"}</label>
          <Input id="cmp-q" className="mt-1" value={query} maxLength={80} placeholder={kind === "food" ? "Meghana Foods" : "Amul Taaza toned milk 500 ml"}
            onChange={(e) => setQuery(e.target.value)}
            onPaste={(e) => { const t = e.clipboardData.getData("text"); if (LOOKS_SHARED.test(t)) { e.preventDefault(); applyPasted(t); } }} />
          <p className="text-xs text-muted mt-1.5">
            {sourceName ? <>Shared from {sourceName}{price ? <> · {inr(price)} in the shared message</> : null}. </> : null}
            On your phone, tap Share in any shopping or food app and pick FinTrack. Here you can also paste a product link.
          </p>
        </div>
        <div>
          <p className="text-sm text-muted mb-2">Check it on</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {targets.map((t) => (
              <Btn key={t.id} variant="soft" onClick={() => open(t.id)} className="justify-between">
                <span>{t.name}</span><ExternalLink size={15} aria-hidden="true" />
              </Btn>
            ))}
            <Btn variant="ghost" onClick={async () => { const ok = await copyName(query); toast(ok ? "Name copied" : "Type a name first", ok ? "ok" : "err"); }}>
              <Copy size={15} aria-hidden="true" /> Copy name
            </Btn>
          </div>
          <p className="text-xs text-muted mt-2">Prices differ by address, so compare the final total on each app's checkout screen. Fees are included there.</p>
        </div>
      </Card>

      <div className="grid md:grid-cols-2 gap-5">
        <Card className="space-y-3">
          <h2 className="font-medium">Your {ctx.data?.category ?? (kind === "food" ? "Food" : "Groceries")} budget</h2>
          {ctx.isLoading ? <Skeleton className="h-16" /> : !b ? <p className="text-sm text-muted">Couldn't load your budget.</p> : b.limit === null ? (
            <p className="text-sm text-muted">Spent {inr(b.spent)} this month. No budget set for this category yet. <Link to="/plan" className="text-brand">Set one in Plan</Link>.</p>
          ) : (
            <>
              <div className="flex justify-between text-sm"><span className="text-muted">Left this month</span><span className={cx("font-medium", (b.left ?? 0) < 0 && "text-critical")}>{inr(b.left ?? 0)} of {inr(b.limit)}</span></div>
              <div className="h-2 rounded-full bg-raised overflow-hidden"><div className={cx("h-full rounded-full", used >= 100 ? "bg-critical" : used >= 80 ? "bg-high" : "bg-low")} style={{ width: `${used}%` }} /></div>
              <p className="text-xs text-muted">{(b.left ?? 0) < 0 ? "You're already over this budget." : `Spent ${inr(b.spent)} so far.`}</p>
            </>
          )}
        </Card>

        <Card className="space-y-3">
          <h2 className="font-medium">{kind === "food" ? "Food delivery" : "Quick commerce"} this month</h2>
          {ctx.isLoading ? <Skeleton className="h-16" /> : !ctx.data || ctx.data.platforms.length === 0 ? (
            <p className="text-sm text-muted">No payments to these apps recorded this month.</p>
          ) : (
            <>
              <p className="text-sm">{inr(ctx.data.platform_total)} across {ctx.data.platform_orders} order{ctx.data.platform_orders === 1 ? "" : "s"}</p>
              <ul className="space-y-1.5 text-sm">
                {ctx.data.platforms.map((p) => (
                  <li key={p.name} className="flex justify-between gap-3"><span className="text-muted">{p.name}</span><span>{inr(p.total)} · {p.orders} order{p.orders === 1 ? "" : "s"} · avg {inr(p.average)}</span></li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>

      </div>

      {ctx.data && (
        <Card className="space-y-2">
          <h2 className="font-medium flex items-center gap-2"><Lightbulb size={16} aria-hidden="true" />Tips</h2>
          <ul className="list-disc pl-5 space-y-1 text-sm text-muted">{ctx.data.tips.map((t) => <li key={t}>{t}</li>)}</ul>
        </Card>
      )}

      {pictures !== null && (
        <Card className="text-sm">
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={pictures}
              onChange={async (e) => { try { setPictures(await setPictureShare(e.target.checked)); } catch { toast("Couldn't change this setting", "err"); } }} />
            <span>Show FinTrack when sharing pictures
              <span className="block text-xs text-muted">Needed for apps like Blinkit, which share the product picture with its name attached. FinTrack reads only the attached name or link, never the picture. When this is on, FinTrack also appears when you share photos from other apps.</span></span>
          </label>
        </Card>
      )}

      <p className="text-xs text-muted flex items-start gap-2"><ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
        What you compare stays on this device. FinTrack's server only sees whether it's groceries or food, to show your budget. Links in shared messages are discarded, and FinTrack never reads other apps' screens.</p>
    </div>
  );
}
