import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import { MonthProvider, ToastProvider, useToast } from "./components/ui";
import { flushQueue, hasSession, onAuthChange, onServerChange } from "./lib/api";
import { watchUpi } from "./lib/upi";
import Auth from "./pages/Auth";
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
    const stopUpi = watchUpi((n) => { toast(`${n} UPI payment${n > 1 ? "s" : ""} logged`, "info"); qc.invalidateQueries(); });
    return () => { window.removeEventListener("online", flush); stopUpi(); stopServer(); };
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
            <Route path="chat" element={<Chat />} />
            <Route path="import" element={<Import />} />
            <Route path="settings" element={<Settings />} />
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
