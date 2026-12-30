import { http } from "@/lib/http";

export type EssayStatus = "processing" | "done" | "failed";
export type EssayRow = { id: number; kind: string; kind_label: string; status: EssayStatus; score: number | null; excerpt: string; created_at: string };
export type EssayResult = {
  criteria: { id: string; name: string; max: number; score: number; comment: string }[];
  summary: string; strengths: string[]; improvements: { excerpt: string; problem: string; suggestion: string }[];
};
export type Essay = EssayRow & { prompt: string; reference: string; text: string; words: number; result: EssayResult | null; can_retry: boolean };
export type EssayOverview = {
  credits: { limit: number; used: number; left: number; renews_on: string }; available: boolean;
  limits: Record<"prompt" | "reference" | "text", [number, number]>;
  kinds: { id: string; label: string; criteria: { name: string; max: number }[] }[]; results: EssayRow[];
};

export const getEssays = () => http.get<EssayOverview>("/api/essays/").then((r) => r.data);
export const getEssay = (id: number) => http.get<Essay>(`/api/essays/${id}/`).then((r) => r.data);
export const sendEssay = (data: { kind: string; prompt: string; reference: string; text: string }) => http.post<Essay>("/api/essays/", data).then((r) => r.data);
export const retryEssay = (id: number) => http.post<Essay>(`/api/essays/${id}/retry/`).then((r) => r.data);
export const deleteEssay = (id: number) => http.delete(`/api/essays/${id}/`);

export function essayError(reason: unknown) {
  const detail = (reason as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  return typeof detail === "string" ? detail : "Não foi possível concluir. Verifique a conexão e tente de novo.";
}
