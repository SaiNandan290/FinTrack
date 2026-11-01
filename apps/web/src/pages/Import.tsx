import { useQueryClient } from "@tanstack/react-query";
import { FileUp } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Btn, Card, Field, Select, useToast } from "../components/ui";
import { api, ApiError } from "../lib/api";
import { ImportPreview } from "../lib/types";

const FIELDS: { key: string; label: string }[] = [
  { key: "date", label: "Date" }, { key: "amount", label: "Amount" }, { key: "debit", label: "Money out (debit)" }, { key: "credit", label: "Money in (credit)" },
  { key: "kind", label: "Income or expense" }, { key: "category", label: "Category" }, { key: "payment_method", label: "Paid with" }, { key: "description", label: "Note" },
];

export default function Import() {
  const [file, setFile] = useState<File | null>(null);
  const [prev, setPrev] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [mode, setMode] = useState<"transactions" | "budget">("transactions");
  const [useLlm, setUseLlm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ imported: number; duplicates_skipped?: number; skipped: number; errors: string[] } | null>(null);
  const qc = useQueryClient();
  const toast = useToast();

  async function analyse(f: File) {
    setFile(f); setBusy(true); setErr(""); setResult(null);
    const fd = new FormData(); fd.append("file", f); fd.append("use_llm", String(useLlm));
    try {
      const p = await api.upload<ImportPreview>("/import/preview", fd);
      setPrev(p); setMapping(p.mapping); setMode(p.suggested_mode);
    } catch (e) { setPrev(null); setErr(e instanceof ApiError ? e.message : "Upload failed"); } finally { setBusy(false); }
  }
  async function commit() {
    if (!file) return;
    setBusy(true); setErr("");
    const fd = new FormData(); fd.append("file", file);
    fd.append("payload", JSON.stringify({ mode, mapping: Object.fromEntries(Object.entries(mapping).map(([k, v]) => [k, v || null])) }));
    try {
      const r = await api.upload<NonNullable<typeof result>>("/import/commit", fd);
      setResult(r); toast(`Imported ${r.imported} ${mode === "budget" ? "categories" : "transactions"}`); qc.invalidateQueries();
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Import failed"); } finally { setBusy(false); }
  }
  const visible = mode === "budget" ? FIELDS.filter((f) => ["category", "amount"].includes(f.key)) : FIELDS;

  return (
    <div className="space-y-5 max-w-3xl">
      <h1 className="font-display text-3xl font-semibold">Import your budget</h1>
      <Card className="space-y-4">
        <label className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line p-8 text-center cursor-pointer hover:border-brand transition">
          <FileUp className="text-brand" />
          <span className="font-medium">{file ? file.name : "Choose a CSV, Excel, JSON or PDF file"}</span>
          <span className="text-xs text-muted">Any layout and any number of categories. Up to 5 MB. Files are read, not stored.</span>
          <input type="file" className="sr-only" accept=".csv,.tsv,.txt,.xlsx,.xlsm,.json,.pdf" onChange={(e) => e.target.files?.[0] && analyse(e.target.files[0])} />
        </label>
        <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={useLlm} onChange={(e) => setUseLlm(e.target.checked)} /> Let AI double-check the column matching (sends only column names and 3 sample rows)</label>
        {err && <p className="text-sm text-critical" role="alert">{err}</p>}
      </Card>

      {prev && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted">{prev.rows.toLocaleString("en-IN")} rows found{prev.llm_used ? " · AI adjusted the matching" : ""}. Check the matching below.</p>
            <div className="grid grid-cols-2 gap-1 rounded-2xl bg-ink/70 p-1 text-sm">
              {(["transactions", "budget"] as const).map((m) => <button key={m} onClick={() => setMode(m)} className={`rounded-xl px-3 py-1.5 ${mode === m ? "bg-raised" : "text-muted"}`}>{m === "transactions" ? "Spends" : "Budget limits"}</button>)}
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {visible.map((f) => (
              <Field key={f.key} label={f.label}>
                <Select value={mapping[f.key] ?? ""} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value || null })}>
                  <option value="">Not in file</option>{prev.columns.map((c) => <option key={c}>{c}</option>)}
                </Select>
              </Field>
            ))}
          </div>
          {prev.ignored_columns.length > 0 && <p className="text-xs text-muted">Ignored columns: {prev.ignored_columns.join(", ")}</p>}
          <div className="overflow-x-auto rounded-2xl border border-line/60">
            <table className="w-full text-xs"><thead className="bg-raised"><tr>{prev.columns.map((c) => <th key={c} className="text-left font-medium p-2 whitespace-nowrap">{c}</th>)}</tr></thead>
              <tbody>{prev.sample.map((r, i) => <tr key={i} className="border-t border-line/40">{r.map((v, j) => <td key={j} className="p-2 whitespace-nowrap text-muted">{v}</td>)}</tr>)}</tbody></table>
          </div>
          <Btn onClick={commit} disabled={busy}>{busy ? "Importing…" : mode === "budget" ? "Import budget limits" : "Import spends"}</Btn>
        </Card>
      )}

      {result && (
        <Card className="space-y-2">
          <h2 className="font-display text-lg">Done</h2>
          <p className="text-sm">Imported <b>{result.imported}</b>{result.duplicates_skipped ? `, skipped ${result.duplicates_skipped} duplicates` : ""}{result.skipped ? `, ${result.skipped} rows could not be read` : ""}.</p>
          {result.errors.length > 0 && <ul className="text-xs text-muted list-disc pl-5">{result.errors.slice(0, 6).map((e) => <li key={e}>{e}</li>)}</ul>}
          <Link to="/" className="text-brand text-sm underline">Go to your dashboard</Link>
        </Card>
      )}
    </div>
  );
}
