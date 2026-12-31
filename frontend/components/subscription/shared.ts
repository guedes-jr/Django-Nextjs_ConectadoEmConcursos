import type { BillingCycle } from "@/types/plans";

export const cycleNames: Record<BillingCycle, string> = { mensal: "Mensal", semestral: "Semestral", anual: "Anual" };
export const panel = "min-w-0 rounded-2xl border border-slate-200! bg-white p-5 sm:p-6 dark:border-slate-700! dark:bg-slate-900";
export const primary = "min-h-11 rounded-lg bg-blue-700! px-5 font-semibold text-white! disabled:opacity-50";
export const plain = "min-h-11 rounded-lg border border-slate-300! px-5 font-semibold disabled:opacity-50 dark:border-slate-500!";
export const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const day = (value: string) => new Date(value).toLocaleDateString("pt-BR");
