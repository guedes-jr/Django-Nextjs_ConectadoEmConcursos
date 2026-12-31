import { http } from "@/lib/http";
import type { Brand, CheckoutState, Customer, Method } from "@/lib/checkout";
import type { Subscription } from "@/lib/plans";
import type { BillingCycle } from "@/types/plans";

export type Option = {
  plan: string; name: string; cycle: BillingCycle; price: number; current: boolean; schedule: boolean;
  now: { kind: "new" | "renewal" | "upgrade"; amount: number; credit: number } | null;
};
export type Payment = {
  id: number; paid_at: string; plan: string; cycle: BillingCycle | ""; amount: number | null; credit: number | null; method: Method | "";
  period_start: string | null; period_end: string | null; status: "paid" | "refunding" | "refunded";
};
export type Overview = {
  subscription: Subscription | null; enabled: boolean; options: Option[]; history: Payment[];
  withdrawal: { amount: number; until: string; returns_to_previous: boolean } | null;
  refund: { amount: number; requested_at: string } | null;
  saved_card: CheckoutState["saved_card"]; card: CheckoutState["card"]; name: string;
};
export const reasons = {
  price: "Preço", unused: "Não estou usando", content: "Falta conteúdo para o meu concurso",
  problems: "Tive problemas no site", passed: "Já fiz a prova ou fui aprovado", other: "Outro motivo",
} as const;
export type Reason = keyof typeof reasons;

const base = "/api/subscription/";
export const getOverview = async () => (await http.get<Overview>(`${base}overview/`)).data;
export const cancelPlan = async (body: { when: "end" | "now"; reason: Reason | ""; comment: string }) => (await http.post<Overview>(`${base}cancel/`, body)).data;
export const reactivatePlan = async () => (await http.post<Overview>(`${base}reactivate/`)).data;
export const scheduleChange = async (plan: string, cycle: BillingCycle) => (await http.post<Overview>(`${base}change/`, { plan, cycle })).data;
export const unscheduleChange = async () => (await http.delete<Overview>(`${base}change/`)).data;
export const registerCard = async (body: { payment_token: string; brand: Brand; last4: string; customer: Customer }) => (await http.post<{ brand: Brand; last4: string }>(`${base}card/`, body)).data;
