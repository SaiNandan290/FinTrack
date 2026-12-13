import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Sankey, Tooltip, Treemap, XAxis, YAxis, ReferenceDot } from "recharts";
import { compact as compactInr, inr, monthLabel } from "../lib/format";
import { CatRow, PRIORITY_COLOR, Priority, Summary, Trend } from "../lib/types";

export const PALETTE = ["#8b7bff", "#ff5d73", "#ffb347", "#4cc9f0", "#5eeaa8", "#ff8fd8", "#f7e463", "#c084fc", "#fb923c", "#6ee7ff", "#a3e635", "#f472b6"];
const tip = { contentStyle: { background: "#2a2559", border: "1px solid #3a3478", borderRadius: 14, color: "#f1eeff", fontSize: 13 }, itemStyle: { color: "#f1eeff" }, labelStyle: { color: "#a59fd0" } };

/** Two concentric rings: inner = priority totals, outer = categories tinted by their priority. */
export function PriorityRing({ s, size = 300, compact = false }: { s: Summary; size?: number; compact?: boolean }) {
  const inner = s.by_priority.map((p) => ({ name: p.name, value: p.amount, fill: PRIORITY_COLOR[p.name as Priority] }));
  const shade: Record<string, number> = {};
  const outer = s.by_category.slice(0, 14).map((c) => {
    const n = (shade[c.priority] = (shade[c.priority] ?? -1) + 1);
    return { name: c.category, value: c.amount, fill: PRIORITY_COLOR[c.priority], op: Math.max(0.35, 1 - n * 0.14), priority: c.priority };
  });
  const rest = s.by_category.slice(14).reduce((a, c) => a + c.amount, 0);
  if (rest > 0) outer.push({ name: "Other", value: rest, fill: "#6b6699", op: 0.8, priority: "mixed" as Priority });
  return (
    <div className="relative mx-auto" style={{ width: "100%", maxWidth: size, aspectRatio: "1" }}>
      <ResponsiveContainer>
        <PieChart>
          <Pie data={inner} dataKey="value" innerRadius="38%" outerRadius="55%" paddingAngle={2} stroke="none" startAngle={90} endAngle={-270} className="ring-in" isAnimationActive={false}>
            {inner.map((d) => <Cell key={d.name} fill={d.fill} />)}
          </Pie>
          <Pie data={outer} dataKey="value" innerRadius="60%" outerRadius="86%" paddingAngle={1.5} stroke="none" startAngle={90} endAngle={-270} cornerRadius={6} className="ring-in">
            {outer.map((d) => <Cell key={d.name} fill={d.fill} fillOpacity={d.op} />)}
          </Pie>
          <Tooltip {...tip} formatter={(v: number, n: string) => [inr(v), n]} />
        </PieChart>
      </ResponsiveContainer>
      <div className="absolute inset-0 grid place-items-center pointer-events-none">
        <div className="text-center">
          {compact ? <div className="text-[10px] leading-3 text-muted">Spent</div> : null}
          <div className={compact ? "text-[15px] font-bold leading-5 num" : "font-display text-3xl font-semibold num"}>{compact ? compactInr(s.expense) : inr(s.expense)}</div>
          {compact ? null : <div className="text-xs text-muted">spent{s.income ? ` of ${compactInr(s.income)}` : ""}</div>}
        </div>
      </div>
    </div>
  );
}

export function CategoryDonut({ rows }: { rows: CatRow[] }) {
  const top = rows.slice(0, 9);
  const rest = rows.slice(9).reduce((a, c) => a + c.amount, 0);
  const data = [...top.map((r) => ({ name: r.category, value: r.amount })), ...(rest ? [{ name: "Other", value: rest }] : [])];
  return (
    <ResponsiveContainer width="100%" height={300}>
      <PieChart>
        <Pie data={data} dataKey="value" innerRadius="55%" outerRadius="90%" paddingAngle={2} cornerRadius={8} stroke="none">
          {data.map((d, i) => <Cell key={d.name} fill={PALETTE[i % PALETTE.length]} />)}
        </Pie>
        <Tooltip {...tip} formatter={(v: number, n: string) => [inr(v), n]} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12, color: "#a59fd0" }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

type TreeNode = { name: string; size: number; fill: string; share: number };
function TreeCell(p: any) {
  const { x, y, width, height, name, fill, share } = p;
  if (width < 4 || height < 4) return null;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={10} fill={fill} fillOpacity={0.88} stroke="#14112b" strokeWidth={3} />
      {width > 70 && height > 38 && (
        <>
          <text x={x + 10} y={y + 22} fill="#14112b" fontSize={13} fontWeight={700}>{String(name).slice(0, Math.floor(width / 8))}</text>
          <text x={x + 10} y={y + 40} fill="#14112b" fontSize={12}>{Math.round(share * 100)}%</text>
        </>
      )}
    </g>
  );
}
export function CategoryTreemap({ rows }: { rows: CatRow[] }) {
  const data: TreeNode[] = rows.map((r, i) => ({ name: r.category, size: r.amount, fill: PALETTE[i % PALETTE.length], share: r.share }));
  return (
    <ResponsiveContainer width="100%" height={320}>
      <Treemap data={data} dataKey="size" content={<TreeCell />} isAnimationActive={false}>
        <Tooltip {...tip} formatter={(v: number) => inr(v)} />
      </Treemap>
    </ResponsiveContainer>
  );
}

export function PriorityBars({ s }: { s: Summary }) {
  const data = s.by_priority.map((p) => ({ name: p.name, amount: p.amount, fill: PRIORITY_COLOR[p.name as Priority] }));
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} layout="vertical" margin={{ left: 10, right: 20 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" tick={{ fill: "#f1eeff", fontSize: 13 }} axisLine={false} tickLine={false} width={70} />
        <Tooltip {...tip} formatter={(v: number) => inr(v)} cursor={{ fill: "rgba(255,255,255,.04)" }} />
        <Bar dataKey="amount" radius={10} barSize={26}>{data.map((d) => <Cell key={d.name} fill={d.fill} />)}</Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function TrendChart({ t }: { t: Trend }) {
  const data = [...t.months.map((m) => ({ ...m, label: monthLabel(m.month, true) })), { month: t.forecast.month, label: `${monthLabel(t.forecast.month, true)} (est.)`, expense: null as number | null, forecast: t.forecast.expense, income: null as number | null }];
  const last = t.months[t.months.length - 1];
  const withBridge = data.map((d, i) => (i === t.months.length - 1 ? { ...d, forecast: last.expense } : d));
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={withBridge} margin={{ left: 0, right: 10, top: 10 }}>
        <defs>
          <linearGradient id="gExp" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ff5d73" stopOpacity={0.5} /><stop offset="100%" stopColor="#ff5d73" stopOpacity={0} /></linearGradient>
          <linearGradient id="gInc" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#5eeaa8" stopOpacity={0.35} /><stop offset="100%" stopColor="#5eeaa8" stopOpacity={0} /></linearGradient>
        </defs>
        <CartesianGrid stroke="#3a3478" strokeOpacity={0.4} vertical={false} />
        <XAxis dataKey="label" tick={{ fill: "#a59fd0", fontSize: 12 }} axisLine={false} tickLine={false} />
        <YAxis tickFormatter={compactInr} tick={{ fill: "#a59fd0", fontSize: 12 }} axisLine={false} tickLine={false} width={52} />
        <Tooltip {...tip} formatter={(v: number, n: string) => [inr(v), n]} />
        <Area type="monotone" dataKey="income" name="Income" stroke="#5eeaa8" strokeWidth={2.5} fill="url(#gInc)" connectNulls />
        <Area type="monotone" dataKey="expense" name="Spent" stroke="#ff5d73" strokeWidth={2.5} fill="url(#gExp)" connectNulls />
        <Area type="monotone" dataKey="forecast" name="Forecast" stroke="#ffb347" strokeDasharray="6 5" strokeWidth={2.5} fill="none" connectNulls />
        <ReferenceDot x={`${monthLabel(t.forecast.month, true)} (est.)`} y={t.forecast.expense} r={5} fill="#ffb347" stroke="none" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Calendar heatmap: one cell per day, intensity = spend relative to the busiest day. */
export function Heatmap({ daily, month }: { daily: Summary["daily"]; month: string }) {
  const max = Math.max(...daily.map((d) => d.amount), 1);
  const offset = (new Date(`${month}-01T00:00:00`).getDay() + 6) % 7; // Monday first
  const cells: ({ date: string; amount: number } | null)[] = [...Array(offset).fill(null), ...daily];
  return (
    <div>
      <div className="grid grid-cols-7 gap-1.5 text-center text-xs text-muted mb-1.5">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d}>{d}</span>)}</div>
      <div className="grid grid-cols-7 gap-1.5">
        {cells.map((c, i) =>
          c ? (
            <div key={c.date} title={`${c.date}: ${inr(c.amount)}`} className="aspect-square rounded-xl grid place-items-center text-[11px] num"
              style={{ background: c.amount ? `rgba(255, 93, 115, ${0.15 + 0.85 * (c.amount / max)})` : "#2a2559", color: c.amount / max > 0.5 ? "#14112b" : "#a59fd0" }}>
              {Number(c.date.slice(8))}
            </div>
          ) : <div key={`e${i}`} />
        )}
      </div>
      <div className="flex items-center gap-2 mt-3 text-xs text-muted"><span>Quiet</span>
        {[0.15, 0.4, 0.65, 1].map((o) => <i key={o} className="size-4 rounded-md" style={{ background: `rgba(255,93,115,${o})` }} />)}<span>Busiest</span></div>
    </div>
  );
}

function SankeyNode({ x, y, width, height, index, payload }: any) {
  const color = index === 0 ? "#8b7bff" : payload.name === "Savings" ? "#5eeaa8" : PALETTE[index % PALETTE.length];
  const left = index === 0;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={4} fill={color} />
      <text x={left ? x + width + 8 : x - 8} y={y + height / 2} textAnchor={left ? "start" : "end"} dominantBaseline="middle" fill="#f1eeff" fontSize={12}>{payload.name}</text>
    </g>
  );
}
function SankeyLink({ sourceX, targetX, sourceY, targetY, sourceControlX, targetControlX, linkWidth, index }: any) {
  return <path d={`M${sourceX},${sourceY}C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`} fill="none" stroke={PALETTE[(index + 1) % PALETTE.length]} strokeOpacity={0.4} strokeWidth={Math.max(linkWidth, 1)} />;
}
export function SankeyChart({ nodes, links }: { nodes: { name: string }[]; links: { source: number; target: number; value: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={340}>
      <Sankey data={{ nodes, links }} node={<SankeyNode />} link={<SankeyLink />} nodePadding={18} nodeWidth={12} margin={{ left: 10, right: 110, top: 10, bottom: 10 }}>
        <Tooltip {...tip} formatter={(v: number) => inr(v)} />
      </Sankey>
    </ResponsiveContainer>
  );
}

export function PaymentBars({ s }: { s: Summary }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={s.by_payment_method}>
        <CartesianGrid stroke="#3a3478" strokeOpacity={0.4} vertical={false} />
        <XAxis dataKey="name" tick={{ fill: "#a59fd0", fontSize: 12 }} axisLine={false} tickLine={false} />
        <YAxis tickFormatter={compactInr} tick={{ fill: "#a59fd0", fontSize: 12 }} axisLine={false} tickLine={false} width={48} />
        <Tooltip {...tip} formatter={(v: number) => inr(v)} cursor={{ fill: "rgba(255,255,255,.04)" }} />
        <Bar dataKey="amount" radius={[10, 10, 0, 0]}>{s.by_payment_method.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}</Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
