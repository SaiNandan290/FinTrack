import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import { MonthProvider, ToastProvider, useToast } from "./components/ui";
import { api, flushQueue, hasSession, onAuthChange, onServerChange, pinnedKey, pinServer } from "./lib/api";
import { linkUpiAccount, watchUpi } from "./lib/upi";
import Admin from "./pages/Admin";
import Auth from "./pages/Auth";
import Compare from "./pages/Compare";
import Chat from "./pages/Chat";
import Dashboard from "./pages/Dashboard";
import Import from "./pages/Import";
import Plan from "./pages/Plan";
import Settings from "./pages/Settings";
import Transactions from "./pages/Transactions";
import Visualize from "./pages/Visualize";

const client = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } } });

function Background() {
  const qc = useQueryClient();
  const toast = useToast();
  useEffect(() => {
    const flush = () => flushQueue().then((n) => { if (n) { toast(`${n} offline change${n > 1 ? "s" : ""} synced`); qc.invalidateQueries(); } });
    flush();
    window.addEventListener("online", flush);
    const stopServer = onServerChange((u) => { toast(`Reconnected to the server at ${u}`, "info"); qc.invalidateQueries(); });
    // sessions from older versions: remember which server they belong to (used before any automatic address switch)
    if (!pinnedKey()) pinServer().catch(() => {});
    let stopUpi = () => {};
    let alive = true;
    const startUpi = () => { if (alive) stopUpi = watchUpi((n) => { toast(`${n} UPI payment${n > 1 ? "s" : ""} logged`, "info"); qc.invalidateQueries(); }); };
    // link the phone's capture queue to this account first, so only this account's payments are uploaded
    api.get<{ account_id: string }>("/auth/me").then((me) => linkUpiAccount(me.account_id)).catch(() => {}).finally(startUpi);
    return () => { alive = false; window.removeEventListener("online", flush); stopUpi(); stopServer(); };
  }, [qc, toast]);
  return null;
}

function Shell() {
  const [authed, setAuthed] = useState(hasSession());
  useEffect(() => onAuthChange(() => { setAuthed(hasSession()); client.clear(); }), []);
  if (!authed) return <Auth />;
  return (
    <MonthProvider>
      <Background />
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Dashboard />} />
            <Route path="transactions" element={<Transactions />} />
            <Route path="visualize" element={<Visualize />} />
            <Route path="plan" element={<Plan />} />
            <Route path="compare" element={<Compare />} />
            <Route path="chat" element={<Chat />} />
            <Route path="import" element={<Import />} />
            <Route path="settings" element={<Settings />} />
            <Route path="admin" element={<Admin />} />
            <Route path="*" element={<Dashboard />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </MonthProvider>
  );
}

export default function App() {
  return <QueryClientProvider client={client}><ToastProvider><Shell /></ToastProvider></QueryClientProvider>;
}
