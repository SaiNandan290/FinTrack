export type Priority = "critical" | "high" | "medium" | "low";
export const PRIORITIES: Priority[] = ["critical", "high", "medium", "low"];
export const PRIORITY_COLOR: Record<Priority, string> = { critical: "#ff5d73", high: "#ffb347", medium: "#4cc9f0", low: "#5eeaa8" };
export const PAYMENT_METHODS = ["upi", "cash", "credit card", "debit card", "net banking", "wallet", "other"];

export interface Tx {
  id: string; kind: "expense" | "income"; amount: number; category: string; payment_method: string; priority: Priority;
  priority_overridden: boolean; description: string | null; date: string; is_recurring: boolean;
  status: "confirmed" | "pending"; source: string; deleted: boolean; updated_at: string;
  review_reason?: "new_sender" | "unclear_wording" | "possible_duplicate" | "possible_self_transfer" | null;
  category_source?: "user" | "import" | "learned" | "auto" | null;
}
export const REVIEW_LABEL: Record<string, string> = {
  new_sender: "new SMS sender - check it's your bank",
  unclear_wording: "unclear message - check it was a payment",
  possible_duplicate: "maybe captured twice - delete one if so",
  possible_self_transfer: "looks like a transfer between your own accounts - if so, delete it (and the matching payment)",
};
export interface TxInput {
  id?: string; kind: "expense" | "income"; amount: number; category: string; payment_method: string; priority?: Priority | null;
  apply_priority_to_category?: boolean; description?: string | null; date: string; is_recurring: boolean; status?: "confirmed" | "pending";
}
export interface CatRow { category: string; amount: number; count: number; priority: Priority; share: number }
export interface Grouped { name: string; amount: number; share: number }
export interface Summary {
  month: string; income: number; income_source: string; expense: number; savings: number; savings_rate: number | null;
  transaction_count: number; by_category: CatRow[]; by_priority: Grouped[]; by_payment_method: Grouped[];
  daily: { date: string; amount: number }[]; budget_vs_actual: { category: string; limit: number; actual: number; used_pct: number | null }[];
  pending_count: number; pending_total: number; pending_review_count?: number;
  anomalies: { id: string; category: string; amount: number; date: string; typical: number; score: number }[];
}
export interface Trend {
  months: { month: string; income: number; expense: number; savings: number }[];
  forecast: { month: string; expense: number; method: string };
}
export interface Goal { id: number; name: string; target_amount: number; months: number; start_month: string; saved_so_far: number }
export interface GoalProgress extends Goal { end_month: string; active: boolean; months_left: number; monthly_required: number; progress: number }
export interface PlanState {
  month: string; income: number; income_source: string; goals: GoalProgress[]; pending_count: number;
  budgets: { category: string; monthly_limit: number }[]; priority_rules: { category: string; priority: Priority }[];
}
export interface PlanRow { category: string; priority: Priority; baseline: number; recommended: number; cut: number; cut_pct: number; basis: string }
export interface Optimized {
  month: string; income: number; income_source: string; planned_spend: number; target_savings: number; shortfall: number;
  total_cut: number; projected_savings: number; feasible: boolean; max_possible_cut: number; message: string; plan: PlanRow[];
  explanation: string; suggested_months?: number;
}
export interface ChatSource { tool: string; args: Record<string, unknown>; transaction_ids: string[] }
export interface ChatReply { answer: string; sources: ChatSource[]; provider: string; latency_ms: number; notice: string | null }
export interface ImportPreview {
  filename: string; rows: number; columns: string[]; mapping: Record<string, string | null>; suggested_mode: "transactions" | "budget";
  llm_used: boolean; ignored_columns: string[]; sample: string[][];
}
export interface LearningEval {
  labels: number; method: string; builtin_rules_accuracy: number | null; personalised_accuracy: number | null;
  answered_from_memory: number | null; answered_by_model: number | null; note: string | null;
  learning_curve: { after_labels: number; accuracy_last_25: number }[];
  per_category: { category: string; n: number; personal_correct: number; builtin_correct: number }[];
}
