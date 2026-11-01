import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import type { Optimized, PlanState, Summary, Trend, Tx } from "./types";

const poll = { refetchInterval: 60_000, refetchOnWindowFocus: true, staleTime: 15_000 };
export const useSummary = (month: string) => useQuery({ queryKey: ["summary", month], queryFn: () => api.get<Summary>(`/analytics/summary?month=${month}`), ...poll });
export const useTrend = (months = 6) => useQuery({ queryKey: ["trend", months], queryFn: () => api.get<Trend>(`/analytics/trend?months=${months}`), ...poll });
export const useSankey = (month: string) => useQuery({ queryKey: ["sankey", month], queryFn: () => api.get<{ nodes: { name: string }[]; links: { source: number; target: number; value: number }[]; deficit: number }>(`/analytics/sankey?month=${month}`) });
export const usePlanState = (month: string) => useQuery({ queryKey: ["plan", month], queryFn: () => api.get<PlanState>(`/plan/state?month=${month}`), ...poll });
export const useCategories = () => useQuery({ queryKey: ["categories"], queryFn: () => api.get<{ category: string; priority: string; user_rule: boolean }[]>("/plan/categories") });
export const useOptimize = (month: string, enabled: boolean) => useQuery({ queryKey: ["optimize", month], queryFn: () => api.get<Optimized>(`/plan/optimize?month=${month}`), enabled });
export const useTxs = (qs: string) => useQuery({ queryKey: ["txs", qs], queryFn: () => api.get<Tx[]>(`/transactions?${qs}`), ...poll });
